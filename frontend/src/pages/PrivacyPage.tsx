import { Shield } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function PrivacyPage() {
  const { t, language } = useApp();

  const sections =
    language === 'ar'
      ? [
          {
            title: '1. البيانات التي يتم جمعها',
            body: 'نحفظ فقط بيانات الحساب الأساسية (الاسم، البريد الإلكتروني، كلمة المرور المشفرة)، وسجل مهام التحميل الخاصة بك، وتفضيلات الواجهة (اللغة والمظهر).',
          },
          {
            title: '2. حماية الروابط والخوادم (SSRF & Security)',
            body: 'يتم فحص جميع الروابط قبل المعالجة لمنع الوصول إلى الشبكات الداخلية أو العناوين الخاصة، كما تُحفظ الملفات بمعرّفات UUID آمنة مع روابط تحميل موقّعة مؤقتة.',
          },
          {
            title: '3. سجلات التدقيق والتحكم بالملفات',
            body: 'يمكنك حذف أي ملف من مكتبة الوسائط في أي وقت ليُزال نهائياً من التخزين، كما تُسجّل العمليات الحساسة في سجلات التدقيق الأمني لحماية المنصة.',
          },
        ]
      : language === 'fr'
        ? [
            {
              title: '1. Données collectées',
              body: 'Seules les informations de compte (nom, e-mail, mot de passe haché), vos tâches de téléchargement et vos préférences d’interface sont enregistrées.',
            },
            {
              title: '2. Sécurité des médias et protection SSRF',
              body: 'Chaque URL est validée contre les adresses privées/locales. Les fichiers sont stockés via UUID hors racine web et servis via URL signées temporaires.',
            },
            {
              title: '3. Contrôle et suppression',
              body: 'Vous pouvez supprimer définitivement vos fichiers depuis la médiathèque à tout moment.',
            },
          ]
        : [
            {
              title: '1. Data We Store',
              body: 'We store only your account credentials (hashed password), download job history, library file metadata, and interface preferences.',
            },
            {
              title: '2. Security, SSRF Protection & File Isolation',
              body: 'All submitted URLs are validated against private/loopback IP ranges. Processed files are stored under UUID names outside webroot and delivered only through temporary signed routes.',
            },
            {
              title: '3. User Control & Deletion',
              body: 'You may delete any downloaded file from your Media Library at any time, removing it from disk storage immediately.',
            },
          ];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950">
          <Shield className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-2xl font-bold tracking-tight">{t.legal.privacyTitle}</h2>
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
