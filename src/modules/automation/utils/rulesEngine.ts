import type { AutomationRule, AutomationLog, OutOfStockPromptEvent } from '@/shared/types';

function matchText(rule: AutomationRule, text: string): boolean {
  const t = text || '';
  const target = rule.matchCaseSensitive ? t : t.toLowerCase();
  const mv = rule.matchValue || '';
  const mvl = rule.matchCaseSensitive ? mv : mv.toLowerCase();
  switch (rule.matchType) {
    case 'exact':
      return target === mvl;
    case 'contains':
      return mvl ? target.includes(mvl) : false;
    case 'startsWith':
      return mvl ? target.startsWith(mvl) : false;
    case 'endsWith':
      return mvl ? target.endsWith(mvl) : false;
    case 'regex':
      try {
        const re = new RegExp(rule.matchValue, rule.matchCaseSensitive ? '' : 'i');
        return re.test(t);
      } catch {
        return false;
      }
    case 'intent':
      return (
        (target.includes('?') ||
          /\b(what|when|where|who|why|how|is|are|can|do|does|will|stock|available|price|rate)\b/.test(target)) &&
        (!mvl || target.includes(mvl))
      );
    default:
      return false;
  }
}

export function evaluateRule(rule: AutomationRule, incoming: string): boolean {
  let ok = matchText(rule, incoming);
  if (rule.requiresQuestionMark && !incoming.includes('?')) {
    ok = false;
  }
  return ok;
}
