import type { SigningIdentity } from "./signatureTypes";

export const NO_IDENTITY =
  "Digital signatures use a certificate from your organization or a certificate authority. Add one to Keychain Access or connect your security key.";

export type RejectionKind = "validity" | "revoked" | "keyUsage" | "purpose" | "key";

const REJECTIONS: { kind: RejectionKind; pattern: RegExp }[] = [
  { kind: "validity", pattern: /isn't valid until|expired/i },
  { kind: "revoked", pattern: /revoked/i },
  { kind: "keyUsage", pattern: /isn't allowed to make signatures/i },
  { kind: "purpose", pattern: /for other purposes/i },
  { kind: "key", pattern: /kind of key|key is shorter/i },
];

export const UNEXPLAINED_REJECTION = "This certificate can't sign documents.";

export const rejectionKind = (problem: string): RejectionKind | null => REJECTIONS.find((entry) => entry.pattern.test(problem))?.kind ?? null;

function rank(problem: string) {
  const index = REJECTIONS.findIndex((entry) => entry.pattern.test(problem));
  return index < 0 ? REJECTIONS.length : index;
}

export function rejectionReason(problems: string[]) {
  return problems.reduce<string | null>((best, problem) => (best === null || rank(problem) < rank(best) ? problem : best), null) ?? UNEXPLAINED_REJECTION;
}

export type RejectedIdentity = { identity: SigningIdentity; reason: string };

export type CertificateChoices = {
  layout: "none" | "single" | "list";
  usable: SigningIdentity[];
  rejected: RejectedIdentity[];
};

export function certificateChoices(identities: SigningIdentity[]): CertificateChoices {
  const usable = identities.filter((identity) => identity.usable);
  const rejected = identities.filter((identity) => !identity.usable).map((identity) => ({ identity, reason: rejectionReason(identity.problems) }));
  return { layout: usable.length === 0 ? "none" : usable.length === 1 ? "single" : "list", usable, rejected };
}

export function rejectedSummary(rejected: number, usable: number) {
  const other = usable ? "other " : "";
  return rejected === 1 ? `1 ${other}certificate can't sign documents` : `${rejected} ${other}certificates can't sign documents`;
}
