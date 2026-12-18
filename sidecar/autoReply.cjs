'use strict';

/**
 * Auto-reply rules.
 *
 * Pure, synchronous, dependency-free. Given an inbound message and a set of rules,
 * decide whether to reply and with what. Deliberately free of I/O and of any
 * WhatsApp dependency so the matching logic can be tested exhaustively without a
 * browser, a network, or a phone.
 *
 * ## Design rules
 *
 * 1. **First match wins.** Rules are ordered, and the operator writes them in
 *    priority order. Anything else needs a scoring model, and scoring models are
 *    impossible to reason about when you are trying to work out why a customer got
 *    the wrong answer.
 *
 * 2. **Nothing matches means silence.** A business auto-reply that answers every
 *    unmatched message is how you get a WhatsApp account banned. Silence is the
 *    safe default, and it is what the operator opts out of deliberately.
 *
 * 3. **Opt-in per rule, opt-out globally.** Each rule has `enabled`. There is also a
 *    master switch, because the fastest way to stop an auto-reply that is going wrong
 *    must be one control, not a hunt through a list.
 *
 * 4. **Only text.** Media messages are not auto-answered. Replying "here is our price
 *    list" to a photo of fabric tells the customer nothing and burns credibility.
 *    `matchMedia` lets an operator opt in for a specific keyword, deliberately.
 *
 * 5. **Never loop.** A reply sent by this engine must not itself trigger another
 *    reply. `isFromMe` short-circuits before matching, so a rule cannot answer itself.
 *
 * 6. **Placeholders are explicit.** `{name}` is substituted when known and left as-is
 *    when not, rather than being silently deleted - a customer seeing a literal
 *    `{name}` immediately knows the reply was automated, which is better than a
 *    message that reads oddly.
 */

const MAX_RULES = 200;

/** Matching modes the engine understands. `regex` is deliberately absent. */
const MATCH_TYPES = new Set(['contains', 'exact', 'startsWith', 'endsWith', 'intent']);

/** WhatsApp media types that carry text worth answering. */
const TEXT_TYPES = new Set(['chat', 'text', 'conversation', '']);

/**
 * Normalises a number for matching.
 *
 * WhatsApp addresses arrive as `919812345678@c.us`, `+91 98123-45678`, or
 * `919812345678`. A rule written with spaces and dashes must match any of them, so
 * both sides are reduced to bare digits with a trailing `@c.us` removed.
 */
function normalisePhone(value) {
  return String(value == null ? '' : value)
    .split('@')[0]
    .replace(/\D/g, '');
}

/** Lowercased, whitespace-collapsed text. Nullish becomes an empty string. */
function normaliseText(value) {
  return String(value == null ? '' : value)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Validates and repairs one rule, returning `null` if it cannot be used.
 *
 * A rule with no reply text would silently do nothing while appearing configured, so
 * it is dropped at load time rather than kept and skipped at match time.
 */
function sanitiseRule(raw, index) {
  if (!raw || typeof raw !== 'object') return null;

  const reply = typeof raw.reply === 'string' ? raw.reply.trim() : '';
  // A rule that only asks for a human has no reply text by design. Anything
  // else without text would silently do nothing while appearing configured.
  const promptOperator = Boolean(raw.promptOperator);
  if (!reply && !promptOperator) return null;

  const matchText = normaliseText(raw.matchText);
  const matchPhoneDigits = normalisePhone(raw.matchPhone);

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `rule-${index}`,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : `Rule ${index + 1}`,
    // With neither a keyword nor a number the rule matches everything, which is the
    // "answer anyone" behaviour rule 2 exists to prevent. Treat it as a catch-all only
    // when the operator has explicitly set `catchAll`, so an empty rule cannot become a
    // blanket responder by accident.
    matchText,
    matchType: MATCH_TYPES.has(raw.matchType) ? raw.matchType : 'contains',
    matchPhone: raw.matchPhone ? matchPhoneDigits : '',
    matchMedia: Boolean(raw.matchMedia),
    catchAll: Boolean(raw.catchAll) && !matchText && !matchPhoneDigits,
    reply,
    // A prompt rule pauses for a human instead of answering. It is still a real
    // match, and it is logged, but nothing is sent automatically.
    promptOperator,
    // Carried so the prompt can name what the customer asked about.
    stockItemId: typeof raw.stockItemId === 'string' ? raw.stockItemId : '',
    stockItemName: typeof raw.stockItemName === 'string' ? raw.stockItemName : '',
    enabled: raw.enabled !== false,
    // Guards against a rule firing twice for one conversation in quick succession.
    cooldownMs: Number.isFinite(raw.cooldownMs) && raw.cooldownMs > 0 ? raw.cooldownMs : 60_000,
  };
}

/**
 * Normalises a stored rule set: drops unusable entries, caps the count, and always
 * returns an array (never null) so callers need no guard.
 */
function sanitiseRules(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_RULES).map(sanitiseRule).filter(Boolean);
}

/** Question / stock / price heuristics shared by intent matching. */
function intentMatches(text) {
  return (
    text.includes('?') ||
    /\b(what|when|where|who|why|how|is|are|can|do|does|will|stock|available|price|rate)\b/.test(text)
  );
}

/** Does this message's text match the rule's text, using its match type? */
function textMatches(rule, text) {
  const type = rule.matchType || 'contains';
  if (!rule.matchText) {
    // An intent rule with no keyword is the operator saying "anything that
    // reads like a question". Every other type with no keyword matches nothing.
    return type === 'intent' ? intentMatches(text) : false;
  }
  switch (type) {
    case 'exact':
      return text === rule.matchText;
    case 'startsWith':
      return text.startsWith(rule.matchText);
    case 'endsWith':
      return text.endsWith(rule.matchText);
    case 'intent':
      return intentMatches(text) && text.includes(rule.matchText);
    case 'contains':
    default:
      // Substring match, not word match: customers type "rate?", "rate", "rates" and
      // "rate list", and only the first contains the operator's word exactly.
      return text.includes(rule.matchText);
  }
}

/** Does this rule's number match the sender's? */
function phoneMatches(rule, phone) {
  if (!rule.matchPhone) return false;
  return normalisePhone(phone) === rule.matchPhone;
}

/**
 * Decides whether an inbound message should be answered.
 *
 * @param {object} input
 * @param {string} input.from          Sender address, any WhatsApp form.
 * @param {string} input.body          Message text.
 * @param {string} [input.type]        WhatsApp message type; defaults to text.
 * @param {boolean} [input.fromMe]     True when this engine sent it.
 * @param {number} [input.now]         Epoch ms, for cooldown checks.
 * @param {Array}  input.rules         Stored rules, in order.
 * @param {object} [options]
 * @param {boolean} [options.enabled]  Master switch. Defaults to true.
 * @param {object} [options.recent]    Map/record of `phone -> epoch ms` last reply.
 * @returns {{ reply: string|null, rule: object|null, reason: string }}
 */
function decide(input, options = {}) {
  const {
    from = '',
    body = '',
    type = 'chat',
    fromMe = false,
    now = Date.now(),
  } = input || {};

  const masterEnabled = options.enabled !== false;

  // Rule 5: never answer our own traffic.
  if (fromMe) {
    return { reply: null, rule: null, reason: 'outbound-message' };
  }

  // Rule 2: the master switch off means silence, unconditionally.
  if (!masterEnabled) {
    return { reply: null, rule: null, reason: 'disabled-globally' };
  }

  const rules = sanitiseRules(input && input.rules);
  if (rules.length === 0) {
    return { reply: null, rule: null, reason: 'no-rules' };
  }

  const isMedia = !TEXT_TYPES.has(String(type));
  const text = normaliseText(body);
  const phone = normalisePhone(from);

  // A blank message cannot match a keyword, but a catch-all should still see it.
  const blank = text.length === 0;

  for (const rule of rules) {
    if (!rule.enabled) continue;

    // Rule 4: media needs an explicit opt-in.
    if (isMedia && !rule.matchMedia) continue;

    const hit =
      rule.catchAll ||
      phoneMatches(rule, phone) ||
      (!blank && textMatches(rule, text));

    if (!hit) continue;

    // The cooldown is checked before replying, not after, so a duplicate inbound
    // copy of the same message cannot produce two replies.
    const recent = options.recent || {};
    const last = Number(recent[phone] || 0);
    if (Number.isFinite(last) && last > 0 && now - last < rule.cooldownMs) {
      return { reply: null, rule, reason: 'cooldown' };
    }

    // A prompt rule deliberately does not answer: it exists so a human can.
    if (rule.promptOperator) {
      return { reply: null, rule, reason: 'operator-required' };
    }

    if (!rule.reply) {
      return { reply: null, rule, reason: 'no-reply-text' };
    }

    return {
      reply: fillPlaceholders(rule.reply, { name: '', phone }),
      rule,
      reason: rule.catchAll && !rule.matchText && !rule.matchPhone ? 'catch-all' : 'matched',
    };
  }

  return { reply: null, rule: null, reason: 'no-match' };
}

/**
 * Substitutes `{name}` and `{phone}`.
 *
 * Unknown values are left in place rather than blanked - see design rule 6.
 */
function fillPlaceholders(template, context) {
  return String(template)
    .replace(/\{name\}/g, context.name || '{name}')
    .replace(/\{phone\}/g, context.phone || '{phone}');
}

module.exports = {
  MAX_RULES,
  decide,
  sanitiseRules,
  normalisePhone,
  normaliseText,
  fillPlaceholders,
};