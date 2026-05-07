import crypto from "node:crypto";

function base64url(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  return buffer
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function derToJose(signature, outputLength = 64) {
  const bytes = Buffer.from(signature);
  if (bytes[0] !== 0x30) {
    throw new Error("Invalid DER signature format");
  }

  let offset = 2;
  if (bytes[1] & 0x80) {
    offset = 2 + (bytes[1] & 0x7f);
  }

  if (bytes[offset] !== 0x02) {
    throw new Error("Invalid DER signature integer marker for r");
  }

  const rLength = bytes[offset + 1];
  const r = bytes.subarray(offset + 2, offset + 2 + rLength);
  offset = offset + 2 + rLength;

  if (bytes[offset] !== 0x02) {
    throw new Error("Invalid DER signature integer marker for s");
  }

  const sLength = bytes[offset + 1];
  const s = bytes.subarray(offset + 2, offset + 2 + sLength);

  const rawLength = outputLength / 2;
  const rPadded = Buffer.concat([
    Buffer.alloc(Math.max(0, rawLength - r.length)),
    r.slice(-rawLength),
  ]);
  const sPadded = Buffer.concat([
    Buffer.alloc(Math.max(0, rawLength - s.length)),
    s.slice(-rawLength),
  ]);

  return Buffer.concat([rPadded, sPadded]);
}

export function createJwt({ issuerId, keyId, privateKeyPem }) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "ES256", kid: keyId, typ: "JWT" };
  const payload = { iss: issuerId, aud: "appstoreconnect-v1", exp: now + 60 * 15 };

  const encodedHeader = base64url(JSON.stringify(header));
  const encodedPayload = base64url(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signatureDer = crypto.sign(
    "sha256",
    Buffer.from(signingInput),
    crypto.createPrivateKey(privateKeyPem),
  );

  return `${signingInput}.${base64url(derToJose(signatureDer))}`;
}
