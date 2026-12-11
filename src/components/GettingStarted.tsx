import { useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Languages, Play, Puzzle, User } from "lucide-react";
import { languageSetting, setLanguage, t, type LanguageSetting } from "../lib/i18n";
import { onboarding, useOnboarding } from "../lib/onboarding";
import { profiles, useProfiles, type Profile } from "../lib/profiles";
import { errorMessage } from "../lib/utils";
import { Dialog, Segmented, Spinner } from "./Primitives";

const steps = ["welcome", "profile", "sources", "demo"] as const;

type GettingStartedProps = {
  onAddons: () => void;
  onAccount: () => void;
  onDemo: () => Promise<void>;
};

/** Only the selected profile's name is edited; this never creates a profile or changes its protection. */
function ProfileName({ profile, onBack, disabled }: { profile?: Profile; onBack: () => void; disabled: boolean }) {
  const [name, setName] = useState(profile?.name ?? "");
  const [error, setError] = useState("");
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      if (disabled) return;
      setError("");
      if (!profile || profiles.getSnapshot().active !== profile.id) {
        setError(t("onboarding.profileChanged"));
        return;
      }
      try {
        profiles.update(profile.id, { name });
        onboarding.go("sources");
      } catch (cause) {
        setError(errorMessage(cause));
      }
    }}>
      <label className="field-label" htmlFor="onboarding-profile-name">{t("onboarding.profileName")}</label>
      <input id="onboarding-profile-name" className="input" value={name} maxLength={24} autoComplete="off" data-autofocus disabled={disabled}
        onChange={(event) => { setName(event.target.value); setError(""); }} aria-invalid={Boolean(error)} />
      <p className="field-hint">{t("onboarding.profileHint")}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="onboarding-actions">
        <button className="button secondary" type="button" disabled={disabled} onClick={onBack}><ArrowLeft size={14} /> {t("onboarding.back")}</button>
        <button className="button primary" type="submit" disabled={disabled || !profile || !name.trim()}>{t("onboarding.continue")} <ArrowRight size={14} /></button>
      </div>
    </form>
  );
}

/** A resumable guide around existing profiles, addons, account and playback flows. */
export function GettingStarted({ onAddons, onAccount, onDemo }: GettingStartedProps) {
  const snapshot = useOnboarding();
  const profileState = useProfiles();
  const profile = profileState.profiles.find((item) => item.id === profileState.active);
  const [language, setSelectedLanguage] = useState<LanguageSetting>(() => languageSetting());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [picture, setPicture] = useState(snapshot.demo === "confirmed");
  const [sound, setSound] = useState(snapshot.demo === "confirmed");
  if (snapshot.status !== "active") return null;
  const index = steps.indexOf(snapshot.step);
  const canConfirm = snapshot.demo === "started" || snapshot.demo === "confirmed";
  const previous = () => {
    setError("");
    onboarding.go(steps[Math.max(0, index - 1)]);
  };
  const dismiss = () => { if (!busy) onboarding.dismiss(); };
  const continueWithLanguage = async () => {
    setError("");
    if (language === languageSetting()) {
      onboarding.go("profile");
      return;
    }
    setBusy(true);
    try {
      // The language setting reloads the page: save the next step before changing it.
      onboarding.go("profile");
      await setLanguage(language);
    } catch (cause) {
      onboarding.go("welcome");
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  const demo = async () => {
    setBusy(true);
    setError("");
    try { await onDemo(); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  };

  return (
    <Dialog key={snapshot.step} title={t("onboarding.title")} labelledBy="onboarding-step-title" className="compact-dialog wide onboarding-dialog"
      onClose={dismiss} hideClose>
      <div className="onboarding-brand"><img src="/vela.svg" alt="" /><span>Vela</span></div>
      <ol className="onboarding-steps" aria-label={t("onboarding.steps")}>
        {steps.map((step, at) => <li key={step} aria-current={step === snapshot.step ? "step" : undefined}>
          <span className="onboarding-step-number" aria-hidden="true">{at + 1}</span>{t(`onboarding.step.${step}`)}
        </li>)}
      </ol>
      <p className="onboarding-progress">{t("onboarding.progress", { current: index + 1, total: steps.length })}</p>
      <h2 id="onboarding-step-title">{t(`onboarding.heading.${snapshot.step}`)}</h2>
      <p className="onboarding-intro">{t(`onboarding.intro.${snapshot.step}`)}</p>

      {snapshot.step === "welcome" && <>
        <div className="onboarding-language">
          <span className="field-label"><Languages size={15} /> {t("settings.interfaceLanguage")}</span>
          <Segmented label={t("settings.interfaceLanguage")} value={language} onChange={setSelectedLanguage}
            options={[
              { value: "system", label: t("settings.interfaceLanguage.system"), disabled: busy },
              { value: "es", label: "Español", disabled: busy },
              { value: "en", label: "English", disabled: busy },
            ]} />
          <p className="field-hint">{t("onboarding.languageHint")}</p>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="onboarding-actions end">
          <button className="button primary" data-autofocus disabled={busy} onClick={() => void continueWithLanguage()}>
            {busy && <Spinner />} {t("onboarding.continue")} <ArrowRight size={14} />
          </button>
        </div>
      </>}

      {snapshot.step === "profile" && <ProfileName key={profile?.id} profile={profile} onBack={previous} disabled={busy} />}

      {snapshot.step === "sources" && <>
        <div className="onboarding-options">
          <div className="onboarding-option">
            <Puzzle size={19} aria-hidden="true" />
            <div><h3>{t("onboarding.addonsTitle")}</h3><p>{t("onboarding.addonsHint")}</p></div>
            <button className="button secondary" onClick={onAddons}>{t("onboarding.openAddons")} <ArrowRight size={13} /></button>
          </div>
          <div className="onboarding-option">
            <User size={19} aria-hidden="true" />
            <div><h3>{t("onboarding.accountTitle")}</h3><p>{t("onboarding.accountHint")}</p></div>
            <button className="button secondary" onClick={onAccount}>{t("onboarding.openAccount")} <ArrowRight size={13} /></button>
          </div>
        </div>
        <p className="onboarding-note">{t("onboarding.returnHint")}</p>
        <div className="onboarding-actions">
          <button className="button secondary" onClick={previous}><ArrowLeft size={14} /> {t("onboarding.back")}</button>
          <button className="button primary" data-autofocus onClick={() => onboarding.go("demo")}>{t("onboarding.withoutSources")} <ArrowRight size={14} /></button>
        </div>
      </>}

      {snapshot.step === "demo" && <>
        <div className="onboarding-demo">
          <img src="/art/open-cinema-bunny.svg" alt="" />
          <div><h3>{t("onboarding.demoTitle")}</h3><p>{t("onboarding.demoHint")}</p>
            <button className="button secondary" data-autofocus disabled={busy} onClick={() => void demo()}>
              {busy ? <Spinner /> : <Play size={14} />} {t("onboarding.playDemo")}
            </button>
          </div>
        </div>
        {snapshot.demo === "failed" && <p className="form-error" role="alert">{t("onboarding.demoFailed")}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <fieldset className="onboarding-checks" disabled={!canConfirm || busy}>
          <legend>{t("onboarding.checksTitle")}</legend>
          <label><input type="checkbox" checked={picture && canConfirm} onChange={(event) => setPicture(event.target.checked)} />{t("onboarding.picture")}</label>
          <label><input type="checkbox" checked={sound && canConfirm} onChange={(event) => setSound(event.target.checked)} />{t("onboarding.sound")}</label>
        </fieldset>
        <p className="onboarding-note">{t(canConfirm ? "onboarding.checksHint" : "onboarding.untriedHint")}</p>
        <div className="onboarding-actions">
          <button className="button secondary" disabled={busy} onClick={previous}><ArrowLeft size={14} /> {t("onboarding.back")}</button>
          <button className="button primary" disabled={busy} onClick={() => onboarding.finish(canConfirm && picture && sound)}>
            {canConfirm && picture && sound ? <><CheckCircle2 size={14} /> {t("onboarding.finish")}</> : t(canConfirm ? "onboarding.finishUnconfirmed" : "onboarding.finishUntried")}
          </button>
        </div>
      </>}

      <div className="onboarding-skip"><button className="link-button" disabled={busy} onClick={dismiss}>{t("onboarding.later")}</button>
        <span>{t("onboarding.laterHint")}</span></div>
    </Dialog>
  );
}

/** The app decides when a paused guide may be offered without covering playback or another modal. */
export function GettingStartedResume() {
  const snapshot = useOnboarding();
  if (snapshot.status !== "paused") return null;
  return (
    <div className="onboarding-resume">
      <div><strong>{t("onboarding.resumeTitle")}</strong><p>{t("onboarding.resumeHint")}</p></div>
      <div className="onboarding-resume-actions">
        <button className="button secondary small" onClick={() => onboarding.resume()}>{t("onboarding.resume")}</button>
        <button className="button subtle small" onClick={() => onboarding.dismiss()}>{t("onboarding.later")}</button>
      </div>
    </div>
  );
}

/** Reopening the guide never clears library data or existing configuration. */
export function GettingStartedSettings() {
  const snapshot = useOnboarding();
  return (
    <div className="settings-row">
      <div className="settings-row-text"><span className="settings-row-label">{t("onboarding.title")}</span><p>{t("onboarding.settingsHint")}</p></div>
      <div className="settings-row-control"><button className="button secondary" onClick={() => onboarding.open()}>
        {t(snapshot.status === "complete" ? "onboarding.openAgain" : "onboarding.resume")}
      </button></div>
    </div>
  );
}
