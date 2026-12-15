import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, oauthStartUrl, type OAuthProviders } from "../../lib/api";
import { MaskIcon } from "../../ui";
import googleLogo from "./google.png";

/**
 * Federated sign-in buttons. Only providers the server has credentials for are
 * shown (fetched from /auth/oauth/providers). Clicking is a full-page
 * navigation to the API start endpoint so the auth cookies are set server-side.
 */
export function OAuthButtons() {
  const { t } = useTranslation();
  const [providers, setProviders] = useState<OAuthProviders | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .oauthProviders()
      .then((p) => {
        if (!cancelled) setProviders(p);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!providers || (!providers.google && !providers.facebook)) return null;

  return (
    <div className="mt-6">
      <div className="mb-4 flex items-center gap-3 text-xs uppercase tracking-widest text-ink-muted">
        <span className="h-px flex-1 bg-brass-400/20" />
        {t("auth.or")}
        <span className="h-px flex-1 bg-brass-400/20" />
      </div>

      <div className="flex flex-col gap-3">
        {providers.google ? (
          <a
            href={oauthStartUrl("google")}
            className="flex w-full items-center justify-center gap-3 rounded-card border border-brass-400/20 bg-white py-2.5 font-semibold text-charcoal-900 transition-colors hover:bg-ink-100"
          >
            <GoogleIcon />
            {t("auth.continueGoogle")}
          </a>
        ) : null}

        {providers.facebook ? (
          <a
            href={oauthStartUrl("facebook")}
            className="flex w-full items-center justify-center gap-3 rounded-card bg-[#1877F2] py-2.5 font-semibold text-white transition-opacity hover:opacity-90"
          >
            <FacebookIcon />
            {t("auth.continueFacebook")}
          </a>
        ) : null}
      </div>
    </div>
  );
}

/** Логото на Google — растер от официалния многоцветен знак. */
function GoogleIcon() {
  return <img src={googleLogo} width={18} height={18} alt="" aria-hidden draggable={false} />;
}

function FacebookIcon() {
  return <MaskIcon name="facebook" className="size-[18px]" />;
}
