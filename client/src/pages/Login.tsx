import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { useLocale } from "@/contexts/LocaleContext";
import {
  PWA_INSTALL_AVAILABLE_EVENT,
  canPromptPwaInstall,
  isPwaStandalone,
  promptPwaInstall,
} from "@/lib/pwa";
import { useLocation } from "wouter";
import { isNativeAndroid } from "@/lib/native-app";
import {parseLoginPortal} from "@/lib/portal-entry";

const Login: React.FC = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [selectedPortal, setSelectedPortal] = useState<"admin" | "teacher" | "guardian">(()=>parseLoginPortal(new URLSearchParams(window.location.search).get("portal"))??"teacher");
  const [isLoading, setIsLoading] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [canInstall, setCanInstall] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [, setLocation] = useLocation();
  const { signInWithPassword } = useAuth();
  const { locale: language, direction, setLocale } = useLocale();
  const [entryError,setEntryError]=useState(()=>new URLSearchParams(window.location.search).get("error"));
  const entryMessage=entryError==="portal"?(language==="ar"?"هذا الحساب لا يملك صلاحية البوابة المختارة. اختر الحساب الصحيح.":"This account does not have access to the selected portal. Choose the correct account."):entryError==="verification"?(language==="ar"?"تعذر التحقق من صلاحية البوابة. حاول مجددًا.":"Could not verify portal access. Try again."):"";

  useEffect(() => {
    const refreshInstallState = () => {
      setCanInstall(canPromptPwaInstall() && !isPwaStandalone());
    };

    refreshInstallState();
    window.addEventListener(PWA_INSTALL_AVAILABLE_EVENT, refreshInstallState);
    window.addEventListener("appinstalled", refreshInstallState);

    return () => {
      window.removeEventListener(PWA_INSTALL_AVAILABLE_EVENT, refreshInstallState);
      window.removeEventListener("appinstalled", refreshInstallState);
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMessage("");
    setEntryError(null);

    try {
      const { error } = await signInWithPassword(email, password);

      if (error) {
        const details = `${error.code ?? ""} ${error.message ?? ""}`.toLowerCase();
        let messageAr = "تعذر تسجيل الدخول. تحقق من البريد الإلكتروني وكلمة المرور.";
        let messageEn = "Could not sign in. Check your email and password.";

        if (details.includes("email_not_confirmed")) {
          messageAr = "لم يتم تأكيد البريد الإلكتروني لهذا الحساب. تحقق من رسالة التأكيد أو تواصل مع مسؤول المنصة.";
          messageEn = "This account's email has not been confirmed. Check your confirmation email or contact the platform administrator.";
        } else if (details.includes("too_many_requests") || details.includes("rate limit")) {
          messageAr = "تكررت محاولات الدخول أو إرسال الرسائل كثيرًا. انتظر قليلًا ثم حاول مجددًا.";
          messageEn = "Too many sign-in attempts or messages. Please wait a little and try again.";
        } else if (details.includes("invalid login credentials")) {
          messageAr = "البريد الإلكتروني أو كلمة المرور غير صحيحة، أو أن الحساب غير موجود. إذا نسيت كلمة المرور فاستخدم «نسيت كلمة المرور؟».";
          messageEn = "Email or password is incorrect, or the account does not exist. Use “Forgot password?” if needed.";
        } else if (details.includes("fetch") || details.includes("network") || details.includes("failed to fetch")) {
          messageAr = "تعذر الاتصال بخدمة تسجيل الدخول. تحقق من الإنترنت ثم أعد المحاولة.";
          messageEn = "Could not connect to the sign-in service. Check your internet connection and try again.";
        } else if (details.includes("supabase") || details.includes("configuration")) {
          messageAr = "إعدادات الاتصال بخدمة تسجيل الدخول غير مكتملة. يرجى إبلاغ مسؤول المنصة.";
          messageEn = "Sign-in service configuration is incomplete. Please contact the platform administrator.";
        }

        console.error("[QuranOS auth] sign-in failed", {
          code: error.code ?? "unknown",
          status: error.status ?? "unknown",
          message: error.message,
        });
        setErrorMessage(language === "ar" ? messageAr : messageEn);
        return;
      }

      setLocation(`/post-login?portal=${selectedPortal}`);
    } catch {
      setErrorMessage(
        language === "ar"
          ? "تعذر تسجيل الدخول حاليًا. حاول مرة أخرى لاحقًا."
          : "Could not sign in right now. Please try again later."
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleInstall = async () => {
    setIsInstalling(true);
    try {
      const outcome = await promptPwaInstall();
      if (outcome === "accepted" || outcome === "unavailable") {
        setCanInstall(false);
      }
    } finally {
      setIsInstalling(false);
    }
  };

  const content = {
    ar: {
      descriptor: "منظومة إدارة المدارس القرآنية",
      tagline: "تنظيم • تعليم • متابعة • إتقان",
      portalLabel: "اختر نوع الدخول أولًا",
      adminPortal: "الإدارة",
      teacherPortal: "المعلم",
      guardianPortal: "ولي الأمر",
      email: "البريد الإلكتروني",
      password: "كلمة المرور",
      forgotPassword: "نسيت كلمة المرور؟",
      login: "تسجيل الدخول",
      loading: "جارٍ تسجيل الدخول...",
      install: "تثبيت QuranOS على الهاتف",
      installing: "جارٍ فتح التثبيت...",
      installHint: "يفتح كتطبيق مستقل من الشاشة الرئيسية.",
      installOptions: "اختر طريقة تثبيت المنصة",
      pwaOption: "تثبيت PWA",
      pwaManual: "على أندرويد: قائمة المتصفح ← تثبيت التطبيق. على آيفون: مشاركة ← إضافة إلى الشاشة الرئيسية.",
      apkOption: "تنزيل APK لأندرويد",
      apkHint: "نسخة تجريبية. إذا ثبّت APK سابقًا فقد يلزم حذفه قبل تثبيت هذه النسخة بسبب اختلاف التوقيع؛ زامن بياناتك المحلية أولًا. إشعارات Android الأصلية قيد التفعيل، ويمكن استخدام PWA حاليًا.",
    },
    en: {
      descriptor: "Quran School Management System",
      tagline: "Organize • Teach • Follow up • Excel",
      portalLabel: "Choose your portal first",
      adminPortal: "Administration",
      teacherPortal: "Teacher",
      guardianPortal: "Guardian",
      email: "Email Address",
      password: "Password",
      forgotPassword: "Forgot password?",
      login: "Sign In",
      loading: "Signing in...",
      install: "Install QuranOS on this phone",
      installing: "Opening installer...",
      installHint: "Launch QuranOS as a standalone app from your home screen.",
      installOptions: "Choose how to install",
      pwaOption: "Install PWA",
      pwaManual: "Android: browser menu → Install app. iPhone: Share → Add to Home Screen.",
      apkOption: "Download Android APK",
      apkHint: "Android beta. An earlier APK may need to be uninstalled before this version because its signing key differs; sync local data first. Native push is being activated; PWA notifications remain available.",
    },
  };

  const t = content[language];

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden"
      dir={direction}
      style={{ backgroundColor: "#0F5132" }}
    >
      <div className="absolute inset-0 opacity-[0.08]">
        <svg className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern
              id="islamic-geo"
              x="0"
              y="0"
              width="60"
              height="60"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M30,0 L60,30 L30,60 L0,30 Z"
                fill="none"
                stroke="white"
                strokeWidth="0.8"
              />
              <circle
                cx="30"
                cy="30"
                r="4"
                fill="none"
                stroke="white"
                strokeWidth="0.5"
              />
              <path
                d="M15,15 L45,15 L45,45 L15,45 Z"
                fill="none"
                stroke="white"
                strokeWidth="0.4"
              />
              <circle cx="0" cy="0" r="3" fill="white" opacity="0.3" />
              <circle cx="60" cy="0" r="3" fill="white" opacity="0.3" />
              <circle cx="0" cy="60" r="3" fill="white" opacity="0.3" />
              <circle cx="60" cy="60" r="3" fill="white" opacity="0.3" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#islamic-geo)" />
        </svg>
      </div>

      <div className="absolute top-6 start-6 z-10 flex gap-2">
        <button
          type="button"
          onClick={() => setLocale("ar")}
          className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all duration-200 ${
            language === "ar"
              ? "bg-[#DAAF37] text-[#0F5132] shadow-md"
              : "bg-white/15 text-white hover:bg-white/25"
          }`}
        >
          العربية
        </button>
        <button
          type="button"
          onClick={() => setLocale("en")}
          className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all duration-200 ${
            language === "en"
              ? "bg-[#DAAF37] text-[#0F5132] shadow-md"
              : "bg-white/15 text-white hover:bg-white/25"
          }`}
        >
          English
        </button>
      </div>

      <div className="relative z-20 w-full max-w-md">
        <div className="rounded-2xl bg-white p-8 shadow-2xl">
          <div className="mb-8 text-center">
            <img
              src="/pwa-icon-192.svg?v=3d-1"
              alt="QuranOS"
              className="mx-auto mb-4 size-24 rounded-[1.4rem] object-cover shadow-lg ring-1 ring-black/5"
            />
            <h1
              className="mb-1 text-3xl font-extrabold tracking-tight text-[#0F5132] font-heading"
              dir="ltr"
            >
              Quran<span className="text-[#DAAF37]">OS</span>
            </h1>
            <p className="text-sm font-bold text-[#294C3B]">{t.descriptor}</p>
            <p className="mt-2 text-xs font-semibold text-[#B28820]">{t.tagline}</p>
          </div>

          <form onSubmit={handleLogin} className="space-y-5">
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-bold text-gray-800">{t.portalLabel}</legend>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: "admin", label: t.adminPortal, icon: "🏫" },
                  { id: "teacher", label: t.teacherPortal, icon: "📚" },
                  { id: "guardian", label: t.guardianPortal, icon: "👨‍👩‍👧" },
                ] as const).map(portal => (
                  <button
                    key={portal.id}
                    type="button"
                    aria-pressed={selectedPortal === portal.id}
                    onClick={() => setSelectedPortal(portal.id)}
                    className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-3 text-sm font-bold transition ${selectedPortal === portal.id
                      ? "border-[#0F5132] bg-[#0F5132]/10 text-[#0F5132] ring-2 ring-[#0F5132]/20"
                      : "border-gray-200 bg-white text-gray-600 hover:border-[#0F5132]/40"}`}
                  >
                    <span aria-hidden="true" className="text-xl">{portal.icon}</span>
                    <span>{portal.label}</span>
                  </button>
                ))}
              </div>
              <p className="text-xs leading-5 text-gray-500">
                {language === "ar"
                  ? "هذا اختيار للوجهة فقط؛ سيُتحقق من صلاحيات الحساب بعد تسجيل الدخول."
                  : "This selects the destination only. Account permissions are verified after sign-in."}
              </p>
            </fieldset>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                {t.email}
              </label>
              <Input
                type="email"
                placeholder="admin@school.com"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                className="w-full h-11 text-base"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                {t.password}
              </label>
              <Input
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                className="w-full h-11 text-base"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setLocation("/forgot-password")}
                className="text-sm text-[#0F5132] hover:text-[#B28820] transition-colors font-medium"
              >
                {t.forgotPassword}
              </button>
            </div>

            {(errorMessage||entryMessage) && (
              <p
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
              >
                {errorMessage||entryMessage}
              </p>
            )}

            <Button
              type="submit"
              disabled={isLoading}
              className="w-full h-12 text-base font-semibold rounded-xl transition-all duration-200 shadow-md hover:shadow-lg active:scale-[0.97]"
              style={{ backgroundColor: "#0F5132", color: "white" }}
            >
              {isLoading ? (
                <span className="flex items-center gap-2">
                  <svg
                    className="animate-spin h-5 w-5"
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    ></circle>
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                    ></path>
                  </svg>
                  {t.loading}
                </span>
              ) : (
                t.login
              )}
            </Button>
          </form>

          {!isNativeAndroid() && <div className="mt-5 space-y-3 border-t border-gray-100 pt-5 text-center">
            <h2 className="text-sm font-bold text-[#0F5132]">{t.installOptions}</h2>
            {canInstall ? (
              <button type="button" onClick={() => void handleInstall()} disabled={isInstalling}
                className="w-full rounded-xl border border-[#0F5132]/20 bg-[#F7F5EF] px-4 py-3 text-sm font-bold text-[#0F5132] transition hover:bg-[#F1EDE2] disabled:opacity-60">
                {isInstalling ? t.installing : t.pwaOption}
              </button>
            ) : <p className="rounded-xl bg-[#F7F5EF] p-3 text-xs leading-6 text-[#294C3B]">{t.pwaManual}</p>}
            <a href="/downloads/quranos-android-beta.apk"
              className="block w-full rounded-xl bg-[#0F5132] px-4 py-3 text-sm font-bold text-white hover:bg-[#0B4738]"
              aria-label={t.apkOption}>{t.apkOption}</a>
            <p className="text-xs leading-5 text-gray-500">{t.apkHint}</p>
          </div>}
        </div>
      </div>
    </div>
  );
};

export default Login;
