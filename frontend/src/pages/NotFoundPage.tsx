import { Link } from "react-router-dom";
import { useI18n } from "../i18n/LanguageContext";

export function NotFoundPage() {
  const { t } = useI18n();
  return (
    <div className="status-page">
      <div className="card status-card">
        <div className="status-code">404</div>
        <h1>{t("notfound.title")}</h1>
        <p>{t("notfound.sub")}</p>
        <div className="status-actions">
          <Link to="/" className="btn btn-primary">
            {t("notfound.home")}
          </Link>
        </div>
      </div>
    </div>
  );
}
