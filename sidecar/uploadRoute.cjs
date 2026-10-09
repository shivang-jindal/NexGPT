'use strict';

/**
 * Screenshot upload endpoint.
 *
 * The route is mounted with its own `express.raw` parser and a 12 MB ceiling.
 * That matters: the app-wide `express.json({ limit: '2mb' })` would reject every
 * screenshot (the UI accepts up to 10 MB), and screenshots must never travel as
 * base64 inside JSON - that inflates them by a third and forces the whole file
 * through the server's memory twice.
 *
 * Trust boundary: the client's `Content-Type` and filename are ignored. The
 * extension is sniffed from the bytes, the name is built here, and the sequence
 * comes from a server-owned counter. The client only supplies bytes and, in a
 * future authenticated build, its uid.
 */
const express = require('express');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { buildScreenshotName, sniffExtension, nextSequence, UID_RE } = require('./uploads.cjs');
const { resolveOperator, verificationEnabled } = require('./authVerify.cjs');

/** Bytes. Slightly above the 10 MB the UI advertises, to reject early with a clear message. */
const MAX_BYTES = 12 * 1024 * 1024;
const MIN_BYTES = 16;

function createUploadRouter({ uploadsDir, countersDir }) {
  const router = express.Router();

  router.post(
    '/',
    // Raw body, this route only.
    //
    // `type: () => true`, not `type: '*/*'`. body-parser matches on the
    // Content-Type header, and a request with NO Content-Type matches neither,
    // so `*/*` leaves the body unread and the handler sees the {} that
    // app-level express.json left behind. A predicate that always returns true
    // is the documented way to accept an opaque binary body regardless of the
    // declared type. The content type is then established by magic-byte
    // sniffing below, which is the only trustworthy signal anyway.
    express.raw({ type: () => true, limit: MAX_BYTES }),
    async (req, res) => {
      try {
        const buf = req.body;

        if (!Buffer.isBuffer(buf) || buf.length === 0) {
          return res.status(400).json({ error: 'Empty upload.' });
        }
        if (buf.length > MAX_BYTES) {
          return res
            .status(413)
            .json({ error: `Too large. The limit is ${Math.round(MAX_BYTES / 1024 / 1024)} MB.` });
        }
        if (buf.length < MIN_BYTES) {
          return res.status(400).json({ error: 'Too small to be an image.' });
        }

        // The uid comes from a verified Firebase ID token, not from a header.
        //
        // With no FIREBASE_PROJECT_ID there is nothing to verify against, so the header
        // is used exactly as before and the operator is reported as unverified.
        // Refusing every upload instead would make a fresh checkout unusable - but the
        // response must not claim the caller was authenticated when it was not.
        const operator = await resolveOperator(req);

        const uid = operator.uid || '';
        if (!UID_RE.test(uid)) {
          const detail = verificationEnabled()
            ? 'A valid Firebase ID token is required.'
            : 'A valid operator uid is required.';
          return res.status(401).json({
            error: detail,
            // Distinguishes "nothing was sent" from "what was sent did not verify".
            reason: operator.reason || 'no operator uid',
            verified: operator.verified,
          });
        }

        const ext = sniffExtension(buf);
        if (!ext) {
          return res.status(415).json({
            error: 'Unsupported file type. Only PNG, JPEG, WebP and GIF are accepted.',
          });
        }

        const given = String(req.get('x-nexgpt-given') || '');
        const family = String(req.get('x-nexgpt-family') || '');

        const seq = await nextSequence(countersDir, uid);
        const name = buildScreenshotName({
          uid,
          given,
          family,
          date: new Date(),
          seq,
          ext,
        });

        await fsp.mkdir(uploadsDir, { recursive: true });

        // `name` is produced by buildScreenshotName from an allow-listed uid, a
        // slugged name and a sniffed extension - none of which can contain a
        // separator. The containment check is belt-and-braces: a path bug here
        // would be arbitrary file write.
        const dest = path.join(uploadsDir, name);
        if (path.dirname(path.resolve(dest)) !== path.resolve(uploadsDir)) {
          return res.status(400).json({ error: 'Invalid filename.' });
        }

        await fsp.writeFile(dest, buf);

        return res.status(201).json({
          name,
          size: buf.length,
          seq,
          storedAt: dest,
          // Whether the uid was proven or merely accepted. Surfaced so the client
          // can tell the operator which of the two happened.
          verified: operator.verified,
        });
      } catch (err) {
        // Never echo the buffer, the path, or the exception's internals.
        return res.status(500).json({ error: 'Upload failed.' });
      }
    },
  );

  return router;
}

module.exports = { createUploadRouter, MAX_BYTES };
