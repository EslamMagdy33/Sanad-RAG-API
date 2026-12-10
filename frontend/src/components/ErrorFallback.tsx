import { Link } from "react-router-dom";
import { useI18n } from "../i18n/LanguageContext";

export function ErrorFallback() {
  const { t } = useI18n();
  return (
    <div className="status-page">
      <div className="card status-card" role="alert">
        <h1>{t("err.boundaryTitle")}</h1>
        <p>{t("err.boundarySub")}</p>
        <div className="status-actions">
          <button type="button" className="btn btn-outline" onClick={() => window.location.reload()}>
            {t("err.boundaryReload")}
          </button>
          <Link to="/" className="btn btn-primary">
            {t("err.boundaryHome")}
          </Link>
        </div>
      </div>
    </div>
  );
}
