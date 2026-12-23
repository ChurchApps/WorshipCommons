import React from "react";
import { useI18n } from "../i18n";

interface Props {
  message: string;
  onRetry: () => void;
}

/** Shown when a request failed, so a failure never reads as an empty list. */
export const LoadError: React.FC<Props> = (props) => {
  const { t } = useI18n();
  return <p data-testid="load-error">{props.message} <button type="button" className="text-retry" onClick={props.onRetry}>{t("Try again")}</button></p>;
};
