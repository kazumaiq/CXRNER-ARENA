import { THEMES } from "../../shared/appearance";
import { useApp } from "../lib/appContext";
import { IconCheck } from "./Icons";
import { BrandMark } from "./BrandMark";

const notices = {
  ready: "Выбери цвет арены. Он сохранится в профиле.",
  saving: "Сохраняем тему…",
  saved: "Тема сохранена в профиле",
  offline: "Нет связи с профилем. Показана локальная тема.",
  failed: "Не удалось сохранить. Выбери тему ещё раз.",
};

export function ThemePicker() {
  const { theme, themeStatus, chooseTheme } = useApp();
  return <section className="theme-studio" aria-labelledby="theme-title">
    <h2 className="section-title" id="theme-title">Тема арены</h2>
    <div className="theme-options" role="group" aria-label="Цветовая тема">
      {THEMES.map(id =>
        <button key={id} data-theme={id} aria-pressed={theme === id} type="button"
          disabled={themeStatus === "saving"} onClick={() => void chooseTheme(id)}>
          <span className="theme-preview" aria-hidden="true"><BrandMark compact size={66} /></span>
          <span className="theme-name">{id}<i>{theme === id && <IconCheck size={13}/>}</i></span>
        </button>
      )}
    </div>
    <div role="status" className="theme-note" data-status={themeStatus}>{notices[themeStatus]}</div>
  </section>;
}
