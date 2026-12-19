import type { Language } from '../types';

export const STATUS_LABELS: Record<Language, Record<string, string>> = {
  fr: {
    pending: 'En attente',
    confirmed: 'Confirmée',
    on_hold: 'En pause',
    queued_bridge: 'File Bridge',
    printing: 'Impression',
    ready: 'Prête',
    completed: 'Terminée',
    refused: 'Refusée',
    error: 'Erreur',
    draft: 'Brouillon',
    verifying: 'En vérification',
    approved: 'Validé',
    rejected: 'Refusé',
    online: 'En ligne',
    offline: 'Hors ligne',
    revoked: 'Révoquée',
    busy: 'Occupé',
    active: 'Actif',
    suspended: 'Suspendu',
    expiring: 'Expire bientôt',
  },
  en: {
    pending: 'Pending',
    confirmed: 'Confirmed',
    on_hold: 'On hold',
    queued_bridge: 'Bridge queue',
    printing: 'Printing',
    ready: 'Ready',
    completed: 'Completed',
    refused: 'Refused',
    error: 'Error',
    draft: 'Draft',
    verifying: 'Verifying',
    approved: 'Approved',
    rejected: 'Rejected',
    online: 'Online',
    offline: 'Offline',
    revoked: 'Revoked',
    busy: 'Busy',
    active: 'Active',
    suspended: 'Suspended',
    expiring: 'Expiring soon',
  },
  ar: {
    pending: 'قيد الانتظار',
    confirmed: 'مؤكد',
    on_hold: 'معلق',
    queued_bridge: 'قائمة الجسر',
    printing: 'قيد الطباعة',
    ready: 'جاهز',
    completed: 'مكتمل',
    refused: 'مرفوض',
    error: 'خطأ',
    draft: 'مسودة',
    verifying: 'قيد التحقق',
    approved: 'معتمد',
    rejected: 'مرفوض',
    online: 'متصل',
    offline: 'غير متصل',
    revoked: 'ملغى',
    busy: 'مشغول',
    active: 'نشط',
    suspended: 'موقوف',
    expiring: 'ينتهي قريباً',
  },
};

export const TX_LABELS: Record<Language, Record<string, string>> = {
  fr: {
    client_topup: 'Recharge client',
    order_payment: 'Paiement commande',
    order_refund: 'Remboursement',
    stock_procurement: 'Approvisionnement stock',
    stock_debit_sale: 'Débit vente crédit (90%)',
    commission_earned: 'Commission (10%)',
    manual_adjustment: 'Ajustement',
  },
  en: {
    client_topup: 'Client top-up',
    order_payment: 'Order payment',
    order_refund: 'Refund',
    stock_procurement: 'Stock procurement',
    stock_debit_sale: 'Credit sale debit (90%)',
    commission_earned: 'Commission (10%)',
    manual_adjustment: 'Adjustment',
  },
  ar: {
    client_topup: 'شحن العميل',
    order_payment: 'دفع طلب',
    order_refund: 'استرجاع',
    stock_procurement: 'تزويد المخزون',
    stock_debit_sale: 'خصم بيع رصيد (90%)',
    commission_earned: 'عمولة (10%)',
    manual_adjustment: 'تعديل',
  },
};

export const UI_COPY: Record<
  Language,
  {
    nav: {
      home: string;
      howItWorks: string;
      maps: string;
      pricing: string;
      partner: string;
      login: string;
      start: string;
      clientSpace: string;
      businessSpace: string;
      adminSpace: string;
      logout: string;
    };
    hero: {
      title: string;
      subtitle: string;
      findPoint: string;
      becomePartner: string;
    };
    how: {
      title: string;
      subtitle: string;
      steps: Array<{ title: string; desc: string }>;
      bridgeTitle: string;
      bridgeDesc: string;
    };
    pricing: {
      title: string;
      subtitle: string;
      monthly: string;
      annual: string;
      perMonth: string;
      perYear: string;
      choose: string;
    };
    client: {
      printDoc: string;
      photocopy: string;
      scanDoc: string;
      credits: string;
      orders: string;
      changeShop: string;
      selectFiles: string;
      confirmOrder: string;
    };
    maps: {
      searchPlaceholder: string;
      openNow: string;
      allServices: string;
      directions: string;
      orderHere: string;
      noResults: string;
    };
    common: {
      save: string;
      cancel: string;
      confirm: string;
      loading: string;
      back: string;
      search: string;
      refresh: string;
      close: string;
      light: string;
      dark: string;
    };
  }
> = {
  fr: {
    nav: {
      home: 'Accueil',
      howItWorks: 'Comment ça marche ?',
      maps: 'Trouver un imprimeur',
      pricing: 'Tarifs',
      partner: 'Devenir partenaire',
      login: 'Connexion',
      start: 'Commencer',
      clientSpace: 'Espace client',
      businessSpace: 'QR Print Business',
      adminSpace: 'Super Admin',
      logout: 'Déconnexion',
    },
    hero: {
      title: 'Vos documents, imprimés simplement.',
      subtitle:
        'Envoyez vos documents depuis votre téléphone, choisissez un point d’impression et récupérez vos impressions sans perdre de temps.',
      findPoint: 'Trouver un point d’impression',
      becomePartner: 'Devenir partenaire',
    },
    how: {
      title: 'Comment fonctionne QR Print ?',
      subtitle: 'Un parcours fluide en quatre étapes entre votre téléphone, le cloud et l’imprimante locale.',
      steps: [
        { title: '1. Scanner le QR code', desc: 'Scannez le QR code affiché au comptoir ou choisissez un commerce sur QR Print Maps.' },
        { title: '2. Sélectionner le document', desc: 'Importez vos fichiers PDF, DOCX, XLSX, JPG ou PNG en toute confidentialité.' },
        { title: '3. Choisir options & prix', desc: 'Format, couleur, recto verso, copies : le total est calculé avec les vrais tarifs du commerce.' },
        { title: '4. Récupérer au comptoir', desc: 'Suivez la chronologie en temps réel et retirez vos impressions dès qu’elles sont prêtes.' },
      ],
      bridgeTitle: 'QR Print Bridge pour les professionnels',
      bridgeDesc:
        'Le démon local connecte vos imprimantes USB/Réseau et scanners (CUPS, IPP, eSCL, SANE, WinSpool) au cloud via un jeton chiffré SHA-256.',
    },
    pricing: {
      title: 'Abonnements commerçants',
      subtitle: 'Tarifs lus directement depuis la base de données centrale QR Print.',
      monthly: 'Mensuel',
      annual: 'Annuel',
      perMonth: '/mois',
      perYear: '/an',
      choose: 'Choisir cette formule',
    },
    client: {
      printDoc: 'Imprimer un document',
      photocopy: 'Faire une photocopie',
      scanDoc: 'Numériser un document',
      credits: 'Mes crédits',
      orders: 'Mes commandes',
      changeShop: 'Changer de commerce',
      selectFiles: 'Sélectionner mes documents',
      confirmOrder: 'Confirmer la commande',
    },
    maps: {
      searchPlaceholder: 'Ville, quartier ou commerce...',
      openNow: 'Ouvert actuellement',
      allServices: 'Tous les services',
      directions: 'Itinéraire',
      orderHere: 'Commander',
      noResults: 'Aucun commerce ne correspond à ces critères.',
    },
    common: {
      save: 'Enregistrer',
      cancel: 'Annuler',
      confirm: 'Confirmer',
      loading: 'Chargement...',
      back: 'Retour',
      search: 'Rechercher',
      refresh: 'Actualiser',
      close: 'Fermer',
      light: 'Clair',
      dark: 'Sombre',
    },
  },
  en: {
    nav: {
      home: 'Home',
      howItWorks: 'How it works',
      maps: 'Find a printer',
      pricing: 'Pricing',
      partner: 'Become a partner',
      login: 'Sign in',
      start: 'Get started',
      clientSpace: 'Client portal',
      businessSpace: 'QR Print Business',
      adminSpace: 'Super Admin',
      logout: 'Sign out',
    },
    hero: {
      title: 'Your documents, printed simply.',
      subtitle:
        'Send files from your phone, pick a nearby print shop, and collect your prints without waiting in line.',
      findPoint: 'Find a print point',
      becomePartner: 'Become a partner',
    },
    how: {
      title: 'How QR Print works',
      subtitle: 'Four streamlined steps between your smartphone, the cloud, and the local printer.',
      steps: [
        { title: '1. Scan the QR code', desc: 'Scan the counter QR code or select a shop on QR Print Maps.' },
        { title: '2. Select documents', desc: 'Upload PDF, DOCX, XLSX, JPG, or PNG files securely.' },
        { title: '3. Configure & quote', desc: 'Choose format, color, duplex, and copies with live merchant-verified pricing.' },
        { title: '4. Pick up when ready', desc: 'Follow live order status updates and pick up your prints.' },
      ],
      bridgeTitle: 'QR Print Bridge for print shops',
      bridgeDesc:
        'Our local desktop daemon connects USB/Network printers and scanners (CUPS, IPP, eSCL, SANE, WinSpool) using SHA-256 hashed tokens.',
    },
    pricing: {
      title: 'Merchant plans',
      subtitle: 'Live subscription tiers loaded directly from the QR Print database.',
      monthly: 'Monthly',
      annual: 'Annual',
      perMonth: '/mo',
      perYear: '/yr',
      choose: 'Choose this plan',
    },
    client: {
      printDoc: 'Print a document',
      photocopy: 'Make a photocopy',
      scanDoc: 'Scan a document',
      credits: 'My credits',
      orders: 'My orders',
      changeShop: 'Switch print shop',
      selectFiles: 'Select my documents',
      confirmOrder: 'Confirm order',
    },
    maps: {
      searchPlaceholder: 'City, neighborhood, or shop...',
      openNow: 'Open now',
      allServices: 'All services',
      directions: 'Directions',
      orderHere: 'Order',
      noResults: 'No print shops match your filters.',
    },
    common: {
      save: 'Save',
      cancel: 'Cancel',
      confirm: 'Confirm',
      loading: 'Loading...',
      back: 'Back',
      search: 'Search',
      refresh: 'Refresh',
      close: 'Close',
      light: 'Light',
      dark: 'Dark',
    },
  },
  ar: {
    nav: {
      home: 'الرئيسية',
      howItWorks: 'كيف يعمل؟',
      maps: 'ابحث عن مطبعة',
      pricing: 'الأسعار',
      partner: 'كن شريكاً',
      login: 'تسجيل الدخول',
      start: 'ابدأ الآن',
      clientSpace: 'فضاء العميل',
      businessSpace: 'لوحة التاجر',
      adminSpace: 'الإدارة العامة',
      logout: 'تسجيل الخروج',
    },
    hero: {
      title: 'مستنداتك، تُطبع بكل بساطة.',
      subtitle:
        'أرسل ملفاتك من هاتفك، اختر نقطة طباعة قريبة منك واستلم مطبوعاتك دون إضاعة الوقت.',
      findPoint: 'ابحث عن نقطة طباعة',
      becomePartner: 'كن شريكاً',
    },
    how: {
      title: 'كيف تعمل منصة QR Print؟',
      subtitle: 'مسار بسيط من أربع خطوات بين هاتفك والسحابة والطابعة المحلية.',
      steps: [
        { title: '1. امسح رمز QR', desc: 'امسح الرمز في المتجر أو اختر مطبعة عبر خرائط QR Print.' },
        { title: '2. اختر المستند', desc: 'ارفع ملفات PDF وDOCX وXLSX وJPG وPNG بأمان.' },
        { title: '3. اضبط الخيارات والسعر', desc: 'الحجم، الألوان، الوجهين والنسخ مع حساب فوري بالأسعار الحقيقية.' },
        { title: '4. استلم عند الجاهزية', desc: 'تابع حالة طلبك مباشرة واستلم أوراقك من المتجر.' },
      ],
      bridgeTitle: 'QR Print Bridge للمحترفين',
      bridgeDesc:
        'يربط البرنامج المحلي الطابعات والماسحات الضوئية (USB والشبكة) بالسحابة عبر رموز أمان مشفرة SHA-256.',
    },
    pricing: {
      title: 'اشتراكات التجار',
      subtitle: 'أسعار مسترجعة مباشرة من قاعدة بيانات QR Print.',
      monthly: 'شهري',
      annual: 'سنوي',
      perMonth: '/شهر',
      perYear: '/سنة',
      choose: 'اختر هذه الباقة',
    },
    client: {
      printDoc: 'طباعة مستند',
      photocopy: 'نسخ ضوئي',
      scanDoc: 'مسح ضوئي',
      credits: 'رصيدي',
      orders: 'طلباتي',
      changeShop: 'تغيير المطبعة',
      selectFiles: 'اختر مستنداتي',
      confirmOrder: 'تأكيد الطلب',
    },
    maps: {
      searchPlaceholder: 'مدينة، حي أو اسم المطبعة...',
      openNow: 'مفتوح الآن',
      allServices: 'جميع الخدمات',
      directions: 'الاتجاهات',
      orderHere: 'اطلب الآن',
      noResults: 'لا توجد مطابع مطابقة لخيارات البحث.',
    },
    common: {
      save: 'حفظ',
      cancel: 'إلغاء',
      confirm: 'تأكيد',
      loading: 'جارٍ التحميل...',
      back: 'رجوع',
      search: 'بحث',
      refresh: 'تحديث',
      close: 'إغلاق',
      light: 'فاتح',
      dark: 'داكن',
    },
  },
};
