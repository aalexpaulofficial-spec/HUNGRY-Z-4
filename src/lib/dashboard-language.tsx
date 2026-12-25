import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Globe } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { loadTamilMalayalam, lookUpTamilMalayalam, tamilMalayalamReady } from "@/lib/dashboard-sentences";

export type DashboardLanguage = "en" | "hi" | "kn" | "ta" | "ml";
/** Dates and times in the chosen language, always with the digits printed on bills. */
export const dashboardLocale = (language: DashboardLanguage) => `${language}-IN-u-nu-latn`;
export const DASHBOARD_LANGUAGES: { value: DashboardLanguage; label: string; english: string }[] = [
  { value: "en", label: "English", english: "English" },
  { value: "hi", label: "हिंदी", english: "Hindi" },
  { value: "kn", label: "ಕನ್ನಡ", english: "Kannada" },
  { value: "ta", label: "தமிழ்", english: "Tamil" },
  { value: "ml", label: "മലയാളം", english: "Malayalam" },
];
const isDashboardLanguage = (value: unknown): value is DashboardLanguage => DASHBOARD_LANGUAGES.some((option) => option.value === value);

/** Each pair of languages has its own file, fetched only when one of them is chosen. English needs none. */
let translateHindiKannada: ((input: string, language: "hi" | "kn") => string) | null = null;
let hindiKannadaLoad: Promise<void> | null = null;
function loadHindiKannada(): Promise<void> {
  hindiKannadaLoad ??= import("@/lib/dashboard-words-hi-kn").then((words) => { translateHindiKannada = words.translateHindiKannada; })
    .catch((error: unknown) => { hindiKannadaLoad = null; throw error; });
  return hindiKannadaLoad;
}
const needsLoading = (language: DashboardLanguage) =>
  language === "hi" || language === "kn" ? !translateHindiKannada : language !== "en" && !tamilMalayalamReady();
/** Makes sure a language's words are here before it is shown. */
export const loadDashboardLanguage = async (language: DashboardLanguage) => {
  if (needsLoading(language)) await (language === "hi" || language === "kn" ? loadHindiKannada() : loadTamilMalayalam());
};

const LANGUAGE_STORAGE_KEY = "hungry:language";

/** The language on screen now, for text the page translator cannot reach: dates and the browser's own dialogs. */
let shownLanguage: DashboardLanguage = "en";
export function dashboardDate(value: string | number | Date, options: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" }): string {
  return new Date(value).toLocaleString(dashboardLocale(shownLanguage), options);
}
/** Asks a yes/no question in the dashboard's language. */
export const confirmInLanguage = (question: string) => window.confirm(translateDashboardText(question, shownLanguage));

export function readStoredDashboardLanguage(): DashboardLanguage {
  if (typeof window === "undefined") return "en";
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return isDashboardLanguage(saved) ? saved : "en";
  } catch {
    return "en";
  }
}

// A returning visitor's language starts loading with the page, so it is ready by the time the dashboard is.
if (typeof window !== "undefined") void loadDashboardLanguage(readStoredDashboardLanguage()).catch(() => { /* Tried again when it is shown. */ });

const WEEKDAY_LABEL = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(\s+.+)$/;
function translateLazily(input: string, language: "ta" | "ml"): string {
  const [, leading, core, trailing] = input.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
  if (!core) return input;
  const again = (text: string) => translateLazily(text, language);
  const weekday = core.match(WEEKDAY_LABEL);
  const translated = weekday
    ? `${again(weekday[1]!)}${weekday[2]!.replace(/open|all day|from|to|time|hour|minute/gi, (word) => again(word.toLowerCase()))}`
    : lookUpTamilMalayalam(core, language, again);
  return translated === null ? input : `${leading}${translated}${trailing}`;
}

/** The text in the chosen language, or the English while that language's words are still on their way. */
export function translateDashboardText(input: string, language: DashboardLanguage): string {
  if (language === "en") return input;
  if (language === "ta" || language === "ml") return translateLazily(input, language);
  return translateHindiKannada?.(input, language) ?? input;
}

const originalText = new WeakMap<Node, string>();
const lastText = new WeakMap<Node, string>();
const originalAttributes = new WeakMap<Element, Map<string, string>>();
const lastAttributes = new WeakMap<Element, Map<string, string>>();

/** Translates visible dashboard copy while keeping dynamic food and canteen content intact. */
export function localizeDashboard(root: HTMLElement, language: DashboardLanguage) {
  root.ownerDocument.documentElement.lang = language;
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.parentElement?.closest("[data-no-translate],script,style")) return;
      const current = node.nodeValue ?? "";
      const previous = lastText.get(node);
      if (!originalText.has(node) || (previous !== undefined && current !== previous)) originalText.set(node, current);
      const translated = translateDashboardText(originalText.get(node) ?? current, language);
      lastText.set(node, translated);
      if (current !== translated) node.nodeValue = translated;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as HTMLElement;
    if (element.closest("[data-no-translate],script,style")) return;
    let originals = originalAttributes.get(element);
    if (!originals) { originals = new Map(); originalAttributes.set(element, originals); }
    let translatedAttributes = lastAttributes.get(element);
    if (!translatedAttributes) { translatedAttributes = new Map(); lastAttributes.set(element, translatedAttributes); }
    for (const attribute of ["placeholder", "aria-label", "title", "alt"]) {
      if (!element.hasAttribute(attribute)) continue;
      const current = element.getAttribute(attribute) ?? "";
      const previous = translatedAttributes.get(attribute);
      if (!originals.has(attribute) || (previous !== undefined && current !== previous)) originals.set(attribute, current);
      const translated = translateDashboardText(originals.get(attribute) ?? current, language);
      translatedAttributes.set(attribute, translated);
      if (current !== translated) element.setAttribute(attribute, translated);
    }
    Array.from(element.childNodes).forEach(visit);
  };
  visit(root);
  const observer = new MutationObserver(records => records.forEach(record => {
    if (record.type === "childList") record.addedNodes.forEach(visit);
    else if (record.type === "characterData" || record.type === "attributes") visit(record.target);
  }));
  observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["placeholder", "aria-label", "title", "alt"] });
  return () => observer.disconnect();
}

/** The globe button with the current language in the dashboard's top bar, and the five languages in their own scripts. */
export function LanguageMenu({ language, onChange }: { language: DashboardLanguage; onChange: (value: DashboardLanguage) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  const close = () => { setOpen(false); button.current?.focus(); };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!open) return;
    if (event.key === "Escape") { event.stopPropagation(); close(); return; }
    if (event.key === "Tab") { setOpen(false); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const options = Array.from(box.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []);
    options[(options.indexOf(document.activeElement as HTMLElement) + step + options.length) % options.length]?.focus();
  };
  return <div className="co-language" ref={box} onKeyDown={onKeyDown}>
    <button ref={button} type="button" className="co-language-button" title="Language" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((shown) => !shown)}><Globe aria-hidden="true" /><span className="sr-only">Language</span><b data-no-translate lang={language}>{DASHBOARD_LANGUAGES.find((option) => option.value === language)?.label}</b><ChevronDown aria-hidden="true" /></button>
    {open && <div className="co-language-menu" role="menu" aria-label="Language">
      {DASHBOARD_LANGUAGES.map((option) => <button key={option.value} type="button" role="menuitemradio" aria-checked={option.value === language} tabIndex={-1} lang={option.value} data-no-translate onClick={() => { close(); if (option.value !== language) onChange(option.value); }}>
        <span><b>{option.label}</b>{option.value !== "en" && <small lang="en">{option.english}</small>}</span>{option.value === language && <Check aria-hidden="true" />}
      </button>)}
    </div>}
  </div>;
}

export function useDashboardLanguage(userId: string | null | undefined) {
  const [language, setShown] = useState<DashboardLanguage>(() => { const saved = readStoredDashboardLanguage(); return needsLoading(saved) ? "en" : saved; });
  shownLanguage = language;
  const wanted = useRef(language);
  /** Shows a language as soon as its words are here. The last choice wins if two are made quickly. */
  const setLanguage = useCallback((value: DashboardLanguage) => {
    wanted.current = value;
    if (!needsLoading(value)) { setShown(value); return; }
    loadDashboardLanguage(value).then(() => { if (wanted.current === value) setShown(value); })
      .catch((error) => console.error("Could not load the dashboard language", error));
  }, []);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const languageChangeVersion = useRef(0);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    if (!userId) { setLanguage(readStoredDashboardLanguage()); setLoadedFor(null); return; }
    let alive = true;
    const loadVersion = languageChangeVersion.current;
    setLanguage(readStoredDashboardLanguage());
    void (async () => {
      try {
        const { data } = await supabase.from("user_language_preferences").select("language").eq("user_id", userId).maybeSingle();
        if (!alive) return;
        if (loadVersion === languageChangeVersion.current && isDashboardLanguage(data?.language)) {
          setLanguage(data.language);
          try { window.localStorage.setItem(LANGUAGE_STORAGE_KEY, data.language); } catch { /* Optional browser cache only. */ }
        }
      } catch (error) {
        // Keep the dashboard usable with English if the preference query or client is unavailable.
        console.error("Could not load dashboard language preference", error);
      } finally {
        if (alive) setLoadedFor(userId);
      }
    })();
    return () => { alive = false; };
  }, [userId, setLanguage]);
  const saveLanguage = useCallback(async (value: DashboardLanguage) => {
    languageChangeVersion.current += 1;
    setLanguage(value);
    try { window.localStorage.setItem(LANGUAGE_STORAGE_KEY, value); } catch { /* Keep the in-memory selection. */ }
    if (!userId) return;
    const save = saveQueue.current.then(async () => {
      const { error } = await supabase.from("user_language_preferences").upsert({ user_id: userId, language: value, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (error) console.error("Could not save dashboard language preference", error.message);
    });
    saveQueue.current = save.catch((error) => { console.error("Could not save dashboard language preference", error); });
    await saveQueue.current;
  }, [userId, setLanguage]);
  return { language, saveLanguage, ready: !userId || loadedFor === userId };
}
