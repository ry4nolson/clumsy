import type { SigningIdentity } from "../lib/signatureTypes";
import { certificateChoices, NO_IDENTITY, rejectedSummary, type RejectedIdentity } from "../lib/signingIdentities";
import { formatTime } from "./SignaturesList";

type SignCertificatesProps = {
  identities: SigningIdentity[];
  selected: string | null;
  verb: string;
  onSelect: (fingerprint: string) => void;
};

function UsableDetails({ identity }: { identity: SigningIdentity }) {
  const { certificate } = identity;
  const details = [`Issued by ${certificate.issuer}`, `expires ${formatTime(certificate.notAfter)}`, identity.hardware ? "security key" : null].filter(Boolean).join(", ");
  return (
    <>
      <span className="sign-choice-detail">{details}</span>
      {identity.warnings.map((warning) => (
        <span key={warning} className="sign-choice-detail warning">
          {warning}
        </span>
      ))}
    </>
  );
}

function RejectedCertificates({ rejected, usable }: { rejected: RejectedIdentity[]; usable: number }) {
  return (
    <details className="sign-rejected">
      <summary>{rejectedSummary(rejected.length, usable)}</summary>
      <ul>
        {rejected.map(({ identity, reason }) => (
          <li key={identity.fingerprint}>
            <span>{identity.certificate.commonName}</span>
            <span className="sign-choice-detail">Issued by {identity.certificate.issuer}</span>
            <span className="sign-choice-detail">{reason}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function SignCertificates({ identities, selected, verb, onSelect }: SignCertificatesProps) {
  const { layout, usable, rejected } = certificateChoices(identities);
  return (
    <div className="sign-choices">
      {layout === "none" && <p className="sign-none">{NO_IDENTITY}</p>}
      {layout === "single" && (
        <div className="sign-choice-text sign-single">
          <span>
            {verb} as {usable[0].certificate.commonName}
          </span>
          <UsableDetails identity={usable[0]} />
        </div>
      )}
      {layout === "list" &&
        usable.map((identity) => (
          <label key={identity.fingerprint} className="radio">
            <input type="radio" name="sign-identity" checked={selected === identity.fingerprint} onChange={() => onSelect(identity.fingerprint)} />
            <span className="sign-choice-text">
              <span>{identity.certificate.commonName}</span>
              <UsableDetails identity={identity} />
            </span>
          </label>
        ))}
      {rejected.length > 0 && <RejectedCertificates rejected={rejected} usable={usable.length} />}
    </div>
  );
}
