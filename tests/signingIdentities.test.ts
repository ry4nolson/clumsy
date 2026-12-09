import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SignCertificates } from "../src/components/SignCertificates";
import type { SigningIdentity } from "../src/lib/signatureTypes";
import { certificateChoices, NO_IDENTITY, rejectedSummary, rejectionKind, rejectionReason, UNEXPLAINED_REJECTION } from "../src/lib/signingIdentities";

const EXPIRED = "This certificate expired on 2024-03-01.";
const NOT_YET = "This certificate isn't valid until 2027-01-01.";
const REVOKED = "This certificate was revoked.";
const KEY_USAGE = "This certificate isn't allowed to make signatures.";
const PURPOSE = "This certificate is for other purposes and can't sign documents.";
const WEAK_KEY = "This certificate's RSA key is shorter than 2048 bits.";
const ODD_KEY = "This certificate uses a kind of key Clumsy can't sign with.";
const UNTRUSTED = "Readers may not be able to verify this certificate.";

function identity(name: string, problems: string[] = [], warnings: string[] = []): SigningIdentity {
  return {
    fingerprint: name,
    certificate: { commonName: name, email: null, organization: null, issuer: `${name} CA`, serial: "1", notBefore: "2024-01-01T00:00:00Z", notAfter: "2028-01-01T00:00:00Z", fingerprint: name },
    keyType: "rsa",
    keyBits: 2048,
    hardware: false,
    trusted: warnings.length === 0,
    usable: problems.length === 0,
    problems,
    warnings,
  };
}

const render = (identities: SigningIdentity[], selected: string | null = null) =>
  renderToStaticMarkup(createElement(SignCertificates, { identities, selected, verb: "Sign", onSelect: () => {} })).replaceAll("&#x27;", "'");

describe("certificateChoices", () => {
  it("splits identities into usable and rejected, keeping their order", () => {
    const choices = certificateChoices([identity("A", [EXPIRED]), identity("B"), identity("C", [KEY_USAGE]), identity("D")]);
    expect(choices.usable.map((entry) => entry.fingerprint)).toEqual(["B", "D"]);
    expect(choices.rejected.map((entry) => entry.identity.fingerprint)).toEqual(["A", "C"]);
    expect(choices.rejected.map((entry) => entry.reason)).toEqual([EXPIRED, KEY_USAGE]);
  });

  it("picks the layout from how many can sign", () => {
    expect(certificateChoices([identity("A", [EXPIRED])]).layout).toBe("none");
    expect(certificateChoices([identity("A"), identity("B", [EXPIRED])]).layout).toBe("single");
    expect(certificateChoices([identity("A"), identity("B")]).layout).toBe("list");
  });
});

describe("rejectionReason", () => {
  it("gives one reason in the fixed order, whatever order the problems come in", () => {
    const ordered = [EXPIRED, REVOKED, KEY_USAGE, PURPOSE, WEAK_KEY];
    ordered.forEach((reason, index) => {
      const rest = ordered.slice(index);
      expect(rejectionReason(rest)).toBe(reason);
      expect(rejectionReason([...rest].reverse())).toBe(reason);
    });
  });

  it("treats a certificate that isn't valid yet like an expired one", () => {
    expect(rejectionReason([WEAK_KEY, REVOKED, NOT_YET])).toBe(NOT_YET);
  });

  it("puts a problem it doesn't know after the known ones", () => {
    expect(rejectionReason(["Something new.", ODD_KEY])).toBe(ODD_KEY);
    expect(rejectionReason(["Something new."])).toBe("Something new.");
    expect(rejectionReason([])).toBe(UNEXPLAINED_REJECTION);
  });

  it("recognizes every message the certificate checks produce", () => {
    const source = readFileSync(new URL("../src-tauri/src/signatures/certs.rs", import.meta.url), "utf8");
    const checks = source.slice(source.indexOf("pub fn signing_problems"), source.indexOf("#[cfg(test)]"));
    const messages = [...checks.matchAll(/"(This certificate[^"]*)"/g)].map((match) => match[1]);
    expect(messages.length).toBeGreaterThanOrEqual(6);
    expect(messages.filter((message) => rejectionKind(message) === null)).toEqual([]);
  });
});

it("words the rejected count", () => {
  expect(rejectedSummary(8, 1)).toBe("8 other certificates can't sign documents");
  expect(rejectedSummary(1, 2)).toBe("1 other certificate can't sign documents");
  expect(rejectedSummary(3, 0)).toBe("3 certificates can't sign documents");
});

describe("SignCertificates", () => {
  it("shows one usable certificate as a line, with no radio buttons", () => {
    const html = render([identity("Ada Lovelace", [], [UNTRUSTED]), identity("Old", [EXPIRED])], "Ada Lovelace");
    expect(html).toContain("Sign as Ada Lovelace");
    expect(html).toContain("Issued by Ada Lovelace CA, expires ");
    expect(html).toContain(UNTRUSTED);
    expect(html).not.toContain("<input");
    expect(html).toContain("<summary>1 other certificate can't sign documents</summary>");
  });

  it("lists only usable certificates as radio buttons when there are several", () => {
    const html = render([identity("A"), identity("Old", [EXPIRED]), identity("B")], "B");
    expect(html.match(/type="radio"/g)).toHaveLength(2);
    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).not.toContain("Sign as");
  });

  it("gives each rejected certificate its name, issuer, and one reason, collapsed and never the warning", () => {
    const html = render([identity("A"), identity("Old", [WEAK_KEY, PURPOSE, EXPIRED], [UNTRUSTED])]);
    const rejected = html.slice(html.indexOf("<details"));
    expect(rejected).not.toContain("<details open");
    expect(rejected).toContain("Old");
    expect(rejected).toContain("Issued by Old CA");
    expect(rejected).toContain(EXPIRED);
    expect(rejected).not.toContain(PURPOSE);
    expect(rejected).not.toContain(WEAK_KEY);
    expect(html).not.toContain(UNTRUSTED);
    expect(rejected).not.toContain("<input");
  });

  it("explains what's needed when nothing can sign", () => {
    const html = render([identity("Old", [EXPIRED])]);
    expect(html).toContain(NO_IDENTITY);
    expect(html).not.toContain("<input");
    expect(html).toContain("<summary>1 certificate can't sign documents</summary>");
  });

  it("leaves the disclosure out when nothing was rejected", () => {
    expect(render([identity("A")])).not.toContain("<details");
  });
});
