import type { Route } from "./+types/privacy";
import { ISSUES } from "~/lib/links";
import { pageMeta } from "~/lib/meta";

export function meta(_args: Route.MetaArgs) {
  return pageMeta(
    "Privacy · Clumsy",
    "What Clumsy keeps on your computer, and the few times it goes online.",
  );
}

export default function Privacy() {
  return (
    <main className="section changelog">
      <div className="section__inner changelog__inner">
        <div className="section__header">
          <p className="section__label">Last updated December 31, 2026</p>
          <h1 className="section__title">Privacy</h1>
          <p className="section__body">
            Clumsy has no account, no ads, and no tracking. Your files stay on
            your computer unless you send them somewhere.
          </p>
        </div>

        <div className="prose">
          <h2>What stays on your computer</h2>
          <p>
            Clumsy opens the files you pick and saves them where you tell it to.
            It also keeps a list of recent files, your settings, and anything
            you&apos;ve saved in it, like signatures, stamps, tools, and the name
            you put on comments. We never get any of it.
          </p>
          <p>
            Your name, signatures, and comments do become part of a PDF when you
            save them into it, so anyone you give that file to can see them.
          </p>

          <h2>When Clumsy goes online</h2>
          <p>
            Whoever runs the server on the other end sees your IP address, the
            same as when you visit a website. Clumsy never sends your documents
            anywhere on its own. It doesn&apos;t come with any plugins, but if you
            install one, that plugin might.
          </p>
          <ul>
            <li>
              <strong>Updates.</strong> It asks GitHub whether there&apos;s a new
              version. The Microsoft Store copy skips this, since the Store
              handles its updates, and so do the phone and tablet versions.
            </li>
            <li>
              <strong>Text recognition.</strong> The first time you use a
              language, it downloads that language&apos;s data from GitHub. The
              recognizing happens on your computer.
            </li>
            <li>
              <strong>Pictures in Markdown files.</strong> If a file points to a
              picture on the web, opening the file loads it from there.
            </li>
            <li>
              <strong>Digital signatures, on a Mac.</strong> Checking or adding
              one can contact the certificate&apos;s issuer and a timestamp
              server. They get certificate details and a fingerprint of the
              signature, not the document.
            </li>
            <li>
              <strong>Plugins.</strong> Clumsy comes with none. If you add one, it
              can only do what you approved when you installed it, which can
              include sending a document to the sites it listed. What happens to
              it there is up to whoever runs them.
            </li>
          </ul>

          <h2>This website</h2>
          <p>
            Netlify hosts the site, the fonts come from Google, and downloads
            come from GitHub, so each of them sees your IP address. The site
            remembers in your browser whether you picked Mac or Windows in the
            guides. If you chip in, Stripe handles the payment and we never see
            your card number. Stripe does show us the payment and the contact
            details you give it.
          </p>

          <h2>What you control</h2>
          <p>
            You can turn off or remove plugins in Clumsy, and clear your recent
            files there. Removing Clumsy&apos;s data folder removes the rest. We
            don&apos;t have a copy of your files or settings to look up or
            delete.
          </p>

          <h2>Questions</h2>
          <p>
            <a href={ISSUES}>Ask on GitHub</a>. That page is public, so leave
            out anything private. If this policy changes, the new version goes
            here with a new date.
          </p>
        </div>
      </div>
    </main>
  );
}
