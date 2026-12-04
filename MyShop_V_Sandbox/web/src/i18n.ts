import { createContext, useContext } from 'react';

export type Lang = 'en' | 'fr' | 'de' | 'ar' | 'hi';
export const RTL: Lang[] = ['ar'];
export const LANG_NAMES: Record<Lang, string> = { en: 'English', fr: 'Français', de: 'Deutsch', ar: 'العربية', hi: 'हिन्दी' };

const en = {
  sandbox: 'SANDBOX · test data · nothing here is real', search: 'Search products', searchBtn: 'Search', cart: 'Cart', orders: 'My orders',
  rewards: 'Rewards', pulse: 'Pulse', signIn: 'Sign in', signOut: 'Sign out', home: 'Home', addToCart: 'Add to cart', added: 'Added',
  checkout: 'Checkout', placeOrder: 'Place order', subtotal: 'Subtotal', delivery: 'Delivery', total: 'Total', points: 'points',
  reorder: 'Running low? Reorder in one tap', reorderIn: 'runs out in {n} days', pulseTitle: 'Have your say: would you buy this?',
  wouldBuy: 'Would buy', wouldBuyLower: 'Would buy at a lower price', notForMe: 'Not for me', thanksVote: 'Thanks — your vote counts.',
  sponsored: 'Sponsored', inStock: 'In stock', outOfStock: 'Out of stock', similar: 'Similar products', reviews: 'Reviews',
  likeMe: 'Reviews from people like me', ingredients: 'Ingredients', offers: 'Other sellers', groupBuy: 'Group buy',
  join: 'Join', homeDelivery: 'Home delivery', clickCollect: 'Click & collect', locker: 'Parcel locker', payment: 'Payment',
  cardNumber: 'Card number', testCards: 'Test cards (sandbox)', usePoints: 'Use points', orderPlaced: 'Order placed',
  status: 'Status', track: 'Tracking', returnItems: 'Return items', writeReview: 'Write a review', submit: 'Submit',
  contact: 'Phone (+999…) or e-mail (@example.com)', sendCode: 'Send code', code: 'Code', verify: 'Verify', inbox: 'Demo Inbox',
  balance: 'Balance', tier: 'Tier', nextTier: '{n} points to {tier}', empty: 'Nothing here yet.', loading: 'Loading…',
  persona: 'Persona', switchTo: 'Switch persona', reset: 'Reset demo', language: 'Language', attribution: 'Product data',
  storefront: 'Store', admin: 'Back office', partner: 'Partner', platform: 'Platform', all: 'All', sort: 'Sort',
  priceLow: 'Price: low to high', priceHigh: 'Price: high to low', relevance: 'Relevance', results: '{n} results',
  qty: 'Qty', remove: 'Remove', reason: 'Reason', back: 'Back', challenge: '3-D Secure check', approve: 'Approve', decline: 'Decline',
  stores: 'Stores', slot: 'Delivery slot', free: 'Free', aiLabel: 'Rules-based in sandbox',
};
type Dict = typeof en;

const fr: Partial<Dict> = {
  sandbox: 'SANDBOX · données de test · rien n’est réel', search: 'Rechercher des produits', searchBtn: 'Rechercher', cart: 'Panier', orders: 'Mes commandes',
  rewards: 'Fidélité', signIn: 'Se connecter', signOut: 'Se déconnecter', home: 'Accueil', addToCart: 'Ajouter au panier', added: 'Ajouté',
  checkout: 'Commander', placeOrder: 'Valider la commande', subtotal: 'Sous-total', delivery: 'Livraison', total: 'Total', points: 'points',
  reorder: 'Bientôt épuisé ? Recommandez en un clic', reorderIn: 'épuisé dans {n} jours', pulseTitle: 'Votre avis : l’achèteriez-vous ?',
  wouldBuy: 'Je l’achèterais', wouldBuyLower: 'À un prix plus bas', notForMe: 'Pas pour moi', thanksVote: 'Merci, votre vote compte.',
  sponsored: 'Sponsorisé', inStock: 'En stock', outOfStock: 'Rupture', similar: 'Produits similaires', reviews: 'Avis',
  likeMe: 'Avis de personnes comme moi', ingredients: 'Ingrédients', offers: 'Autres vendeurs', groupBuy: 'Achat groupé', join: 'Rejoindre',
  homeDelivery: 'Livraison à domicile', clickCollect: 'Retrait en magasin', locker: 'Consigne', payment: 'Paiement', cardNumber: 'Numéro de carte',
  testCards: 'Cartes de test (sandbox)', usePoints: 'Utiliser mes points', orderPlaced: 'Commande passée', status: 'Statut', track: 'Suivi',
  returnItems: 'Retourner des articles', writeReview: 'Donner mon avis', submit: 'Envoyer', contact: 'Téléphone (+999…) ou e-mail (@example.com)',
  sendCode: 'Recevoir un code', code: 'Code', verify: 'Valider', inbox: 'Boîte de démo', balance: 'Solde', tier: 'Niveau',
  nextTier: 'Encore {n} points pour {tier}', empty: 'Rien pour l’instant.', loading: 'Chargement…', persona: 'Persona',
  switchTo: 'Changer de persona', reset: 'Réinitialiser la démo', language: 'Langue', attribution: 'Données produits', storefront: 'Boutique',
  admin: 'Back-office', all: 'Tout', sort: 'Trier', priceLow: 'Prix croissant', priceHigh: 'Prix décroissant', relevance: 'Pertinence',
  results: '{n} résultats', qty: 'Qté', remove: 'Retirer', reason: 'Motif', back: 'Retour', challenge: 'Vérification 3-D Secure',
  approve: 'Approuver', decline: 'Refuser', stores: 'Magasins', slot: 'Créneau', free: 'Offerte', aiLabel: 'Règles simples (sandbox)',
};
const de: Partial<Dict> = {
  sandbox: 'SANDBOX · Testdaten · nichts hier ist echt', search: 'Produkte suchen', searchBtn: 'Suchen', cart: 'Warenkorb', orders: 'Meine Bestellungen',
  rewards: 'Prämien', signIn: 'Anmelden', signOut: 'Abmelden', home: 'Start', addToCart: 'In den Warenkorb', added: 'Hinzugefügt',
  checkout: 'Zur Kasse', placeOrder: 'Bestellen', subtotal: 'Zwischensumme', delivery: 'Lieferung', total: 'Gesamt', points: 'Punkte',
  reorder: 'Bald leer? Mit einem Tipp nachbestellen', reorderIn: 'leer in {n} Tagen', pulseTitle: 'Ihre Meinung: Würden Sie das kaufen?',
  wouldBuy: 'Würde ich kaufen', wouldBuyLower: 'Zu einem niedrigeren Preis', notForMe: 'Nichts für mich', thanksVote: 'Danke – Ihre Stimme zählt.',
  sponsored: 'Gesponsert', inStock: 'Auf Lager', outOfStock: 'Ausverkauft', similar: 'Ähnliche Produkte', reviews: 'Bewertungen',
  likeMe: 'Bewertungen von Menschen wie mir', ingredients: 'Inhaltsstoffe', offers: 'Weitere Anbieter', groupBuy: 'Gruppenkauf', join: 'Mitmachen',
  homeDelivery: 'Lieferung nach Hause', clickCollect: 'Abholung im Laden', locker: 'Paketstation', payment: 'Zahlung', cardNumber: 'Kartennummer',
  testCards: 'Testkarten (Sandbox)', usePoints: 'Punkte einlösen', orderPlaced: 'Bestellung aufgegeben', status: 'Status', track: 'Sendungsverfolgung',
  returnItems: 'Artikel zurückgeben', writeReview: 'Bewertung schreiben', submit: 'Senden', contact: 'Telefon (+999…) oder E-Mail (@example.com)',
  sendCode: 'Code senden', code: 'Code', verify: 'Bestätigen', inbox: 'Demo-Posteingang', balance: 'Guthaben', tier: 'Stufe',
  nextTier: 'Noch {n} Punkte bis {tier}', empty: 'Noch nichts vorhanden.', loading: 'Wird geladen…', switchTo: 'Persona wechseln',
  reset: 'Demo zurücksetzen', language: 'Sprache', attribution: 'Produktdaten', storefront: 'Shop', admin: 'Backoffice', all: 'Alle',
  sort: 'Sortieren', priceLow: 'Preis aufsteigend', priceHigh: 'Preis absteigend', relevance: 'Relevanz', results: '{n} Ergebnisse',
  qty: 'Menge', remove: 'Entfernen', reason: 'Grund', back: 'Zurück', challenge: '3-D-Secure-Prüfung', approve: 'Bestätigen', decline: 'Ablehnen',
  stores: 'Filialen', slot: 'Lieferfenster', free: 'Kostenlos', aiLabel: 'Regelbasiert (Sandbox)',
};
const ar: Partial<Dict> = {
  sandbox: 'بيئة تجريبية · بيانات اختبار · لا شيء هنا حقيقي', search: 'ابحث عن المنتجات', searchBtn: 'بحث', cart: 'السلة', orders: 'طلباتي',
  rewards: 'المكافآت', signIn: 'تسجيل الدخول', signOut: 'تسجيل الخروج', home: 'الرئيسية', addToCart: 'أضف إلى السلة', added: 'تمت الإضافة',
  checkout: 'إتمام الشراء', placeOrder: 'تأكيد الطلب', subtotal: 'المجموع الفرعي', delivery: 'التوصيل', total: 'الإجمالي', points: 'نقاط',
  reorder: 'أوشك على النفاد؟ أعد الطلب بلمسة', reorderIn: 'ينفد خلال {n} أيام', pulseTitle: 'شاركنا رأيك: هل ستشتري هذا؟',
  wouldBuy: 'سأشتريه', wouldBuyLower: 'بسعر أقل', notForMe: 'لا يناسبني', thanksVote: 'شكراً، صوتك مهم.', sponsored: 'إعلان',
  inStock: 'متوفر', outOfStock: 'غير متوفر', similar: 'منتجات مشابهة', reviews: 'التقييمات', likeMe: 'تقييمات من أشخاص مثلي',
  ingredients: 'المكونات', offers: 'بائعون آخرون', groupBuy: 'شراء جماعي', join: 'انضم', homeDelivery: 'توصيل للمنزل',
  clickCollect: 'استلام من المتجر', locker: 'خزانة طرود', payment: 'الدفع', cardNumber: 'رقم البطاقة', testCards: 'بطاقات اختبار',
  usePoints: 'استخدم النقاط', orderPlaced: 'تم الطلب', status: 'الحالة', track: 'التتبع', returnItems: 'إرجاع المنتجات',
  writeReview: 'اكتب تقييماً', submit: 'إرسال', contact: 'الهاتف (+999…) أو البريد (@example.com)', sendCode: 'أرسل الرمز', code: 'الرمز',
  verify: 'تحقق', inbox: 'صندوق العرض', balance: 'الرصيد', tier: 'المستوى', nextTier: '{n} نقطة للوصول إلى {tier}', empty: 'لا شيء بعد.',
  loading: 'جارٍ التحميل…', switchTo: 'تبديل الشخصية', reset: 'إعادة ضبط العرض', language: 'اللغة', attribution: 'بيانات المنتجات',
  storefront: 'المتجر', admin: 'الإدارة', all: 'الكل', sort: 'ترتيب', priceLow: 'السعر: من الأقل', priceHigh: 'السعر: من الأعلى',
  relevance: 'الأكثر صلة', results: '{n} نتيجة', qty: 'الكمية', remove: 'إزالة', reason: 'السبب', back: 'رجوع',
  challenge: 'تحقق 3-D Secure', approve: 'موافقة', decline: 'رفض', stores: 'المتاجر', slot: 'موعد التوصيل', free: 'مجاني', aiLabel: 'قواعد بسيطة (تجريبي)',
};
const hi: Partial<Dict> = {
  sandbox: 'सैंडबॉक्स · परीक्षण डेटा · यहाँ कुछ भी असली नहीं है', search: 'उत्पाद खोजें', searchBtn: 'खोजें', cart: 'कार्ट', orders: 'मेरे ऑर्डर',
  rewards: 'रिवॉर्ड', signIn: 'साइन इन', signOut: 'साइन आउट', home: 'होम', addToCart: 'कार्ट में जोड़ें', added: 'जोड़ा गया',
  checkout: 'चेकआउट', placeOrder: 'ऑर्डर करें', subtotal: 'उप-योग', delivery: 'डिलीवरी', total: 'कुल', points: 'पॉइंट',
  reorder: 'खत्म होने वाला है? एक टैप में दोबारा मँगाएँ', reorderIn: '{n} दिन में खत्म', pulseTitle: 'आपकी राय: क्या आप इसे खरीदेंगे?',
  wouldBuy: 'खरीदूँगा', wouldBuyLower: 'कम दाम पर खरीदूँगा', notForMe: 'मेरे लिए नहीं', thanksVote: 'धन्यवाद, आपका वोट मायने रखता है।',
  sponsored: 'प्रायोजित', inStock: 'स्टॉक में', outOfStock: 'स्टॉक में नहीं', similar: 'मिलते-जुलते उत्पाद', reviews: 'समीक्षाएँ',
  likeMe: 'मेरे जैसे लोगों की समीक्षाएँ', ingredients: 'सामग्री', offers: 'अन्य विक्रेता', groupBuy: 'ग्रुप खरीद', join: 'जुड़ें',
  homeDelivery: 'होम डिलीवरी', clickCollect: 'स्टोर से पिकअप', locker: 'पार्सल लॉकर', payment: 'भुगतान', cardNumber: 'कार्ड नंबर',
  testCards: 'टेस्ट कार्ड (सैंडबॉक्स)', usePoints: 'पॉइंट इस्तेमाल करें', orderPlaced: 'ऑर्डर हो गया', status: 'स्थिति', track: 'ट्रैकिंग',
  returnItems: 'सामान लौटाएँ', writeReview: 'समीक्षा लिखें', submit: 'भेजें', contact: 'फ़ोन (+999…) या ईमेल (@example.com)',
  sendCode: 'कोड भेजें', code: 'कोड', verify: 'पुष्टि करें', inbox: 'डेमो इनबॉक्स', balance: 'बैलेंस', tier: 'स्तर',
  nextTier: '{tier} तक {n} पॉइंट', empty: 'अभी कुछ नहीं।', loading: 'लोड हो रहा है…', switchTo: 'पर्सोना बदलें', reset: 'डेमो रीसेट करें',
  language: 'भाषा', attribution: 'उत्पाद डेटा', storefront: 'स्टोर', admin: 'बैक ऑफ़िस', all: 'सभी', sort: 'क्रम', priceLow: 'कीमत: कम से ज़्यादा',
  priceHigh: 'कीमत: ज़्यादा से कम', relevance: 'प्रासंगिकता', results: '{n} परिणाम', qty: 'मात्रा', remove: 'हटाएँ', reason: 'कारण', back: 'वापस',
  challenge: '3-D Secure जाँच', approve: 'स्वीकार', decline: 'अस्वीकार', stores: 'स्टोर', slot: 'डिलीवरी स्लॉट', free: 'मुफ़्त', aiLabel: 'नियम-आधारित (सैंडबॉक्स)',
};

const DICTS: Record<Lang, Partial<Dict>> = { en, fr, de, ar, hi };
export type Key = keyof Dict;

export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>) {
  let s = (DICTS[lang][key] ?? en[key]) as string;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}

export const LangContext = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'en', setLang: () => {} });
export function useT() {
  const { lang } = useContext(LangContext);
  return (key: Key, vars?: Record<string, string | number>) => translate(lang, key, vars);
}
export function useLang() { return useContext(LangContext); }
