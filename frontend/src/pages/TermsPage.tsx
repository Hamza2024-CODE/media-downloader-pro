import { FileText } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function TermsPage() {
  const { t, language } = useApp();

  const sections =
    language === 'ar'
      ? [
          {
            title: '1. الاستخدام المصرح به واحترام حقوق النشر',
            body: 'تُوفَّر منصة Media Downloader Pro حصرياً لتحميل ومعالجة ملفات الفيديو والصوت التي تملك حقوقها أو تملك إذناً صريحاً من صاحب الحق أو وفق شروط المنصة المصدر. يُحظر استخدام المنصة لتحميل أي مواد محمية بحقوق الطبع دون ترخيص.',
          },
          {
            title: '2. عدم تجاوز أنظمة الحماية (DRM)',
            body: 'لا تقوم المنصة ولا تسمح بتجاوز أنظمة إدارة الحقوق الرقمية (DRM) أو الجدران المدفوعة أو قيود المصادقة أو الوصول إلى حسابات خاصة.',
          },
          {
            title: '3. الحصص والحدود التشغيلية',
            body: 'تخضع حسابات المستخدمين لحدود التخزين والتزامن والسرعة التي يحددها مدير النظام لضمان استقرار الخدمة وأمانها.',
          },
          {
            title: '4. جودة التحويل الصوتي',
            body: 'تحويل الملفات المضغوطة إلى صيغ مثل WAV أو FLAC أو رفع معدل البت يحفظ التوافقية ولا يضيف جودة غير موجودة في المصدر الأصلي.',
          },
        ]
      : language === 'fr'
        ? [
            {
              title: '1. Utilisation autorisée & Droits d’auteur',
              body: 'Media Downloader Pro est strictement destiné aux médias que vous possédez ou pour lesquels vous disposez d’une autorisation explicite conforme aux conditions de la source.',
            },
            {
              title: '2. Aucun contournement DRM ou Paywall',
              body: 'La plateforme ne contourne jamais les protections DRM, les accès payants ni les contrôles d’authentification.',
            },
            {
              title: '3. Quotas et limites système',
              body: 'Les téléchargements sont soumis aux quotas de stockage, limites de taille et règles de bande passante configurés par l’administrateur.',
            },
          ]
        : [
            {
              title: '1. Authorized Use & Copyright Compliance',
              body: 'Media Downloader Pro may only be used to acquire and process media that you own or have explicit permission to download under the source platform’s terms.',
            },
            {
              title: '2. No DRM or Access Control Circumvention',
              body: 'The platform never bypasses DRM, paywalls, authentication gates, or private access controls.',
            },
            {
              title: '3. Quotas, Limits & Fair Use',
              body: 'All accounts operate within administrator-configured storage quotas, file size limits, concurrency caps, and API rate limits.',
            },
          ];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950">
          <FileText className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-2xl font-bold tracking-tight">{t.legal.termsTitle}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">{t.legal.developerCredit}</p>
        </div>
      </div>

      <div className="glass-card space-y-5 p-6">
        {sections.map((s) => (
          <div key={s.title} className="space-y-1.5">
            <h3 className="text-sm font-bold text-zinc-950 dark:text-white">{s.title}</h3>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{s.body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
