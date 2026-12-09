import { createContext, ReactNode, useCallback, useContext, useMemo, useState } from 'react';

type Dict = Record<string, string>;
export type Lang = 'en' | 'sw';

const en: Dict = {
  'nav.market': 'Market',
  'nav.sell': 'Sell produce',
  'nav.listings': 'My produce',
  'nav.offers': 'Offers',
  'nav.orders': 'Orders',
  'nav.admin': 'Admin',
  'nav.signIn': 'Sign in',
  'nav.join': 'Create account',
  'nav.signOut': 'Sign out',
  'hero.title': 'Buy and sell farm produce at prices you can see',
  'hero.body':
    'See what produce really sold for in Uasin Gishu and Nandi this month. Agree a price, pay by M-Pesa, and the farmer is paid once the goods arrive.',
  'hero.browse': 'See produce for sale',
  'hero.sell': 'Sell your produce',
  'board.title': 'Prices this month',
  'board.sold': 'Sold',
  'board.asking': 'Asking now',
  'board.none': 'No sales yet',
  'board.note': 'Sold prices come from completed orders in the last 30 days. Asking prices are what sellers want today.',
  'market.title': 'Produce for sale',
  'filter.crop': 'Crop',
  'filter.county': 'County',
  'filter.maxPrice': 'Highest price per kg',
  'filter.sort': 'Sort by',
  'filter.all': 'All',
  'sort.newest': 'Newest',
  'sort.priceAsc': 'Lowest price',
  'sort.priceDesc': 'Highest price',
  'listing.available': 'available',
  'listing.perKg': 'per kg',
  'listing.verified': 'Verified seller',
  'listing.harvest': 'Harvest',
  'listing.makeOffer': 'Make an offer',
  'listing.signInToOffer': 'Sign in as a buyer to make an offer',
  'listing.none': 'No produce matches those filters yet.',
  'listing.clear': 'Clear filters',
  'offer.quantity': 'How many kg do you want?',
  'offer.price': 'Your price per kg (KES)',
  'offer.delivery': 'Collection',
  'offer.collect': 'I will collect',
  'offer.deliver': 'Deliver to me',
  'offer.location': 'Delivery place',
  'offer.note': 'Message to the seller (optional)',
  'offer.send': 'Send offer',
  'offer.sent': 'Offer sent',
  'offer.total': 'Goods value',
  'auth.phone': 'Phone number',
  'auth.phoneOrEmail': 'Phone number or email',
  'auth.password': 'Password',
  'auth.fullName': 'Full name',
  'auth.role': 'I want to',
  'auth.farmer': 'Sell produce',
  'auth.buyer': 'Buy produce',
  'auth.county': 'County',
  'auth.subCounty': 'Sub-county',
  'auth.signIn': 'Sign in',
  'auth.create': 'Create account',
  'auth.haveAccount': 'Already have an account?',
  'auth.noAccount': 'New to AgriLink?',
  'order.awaiting': 'Waiting for payment',
  'order.confirmed': 'Paid',
  'order.fulfilment': 'On the way',
  'order.fulfilled': 'Received',
  'order.closed': 'Complete',
  'order.cancelled': 'Cancelled',
  'order.disputed': 'Problem reported',
  'order.pay': 'Pay with M-Pesa',
  'order.cancel': 'Cancel order',
  'order.dispatch': 'Mark as dispatched',
  'order.delivered': 'Record delivered weight',
  'order.confirmReceipt': 'Confirm goods received',
  'order.report': 'Report a problem',
  'common.save': 'Save',
  'common.cancel': 'Cancel',
  'common.accept': 'Accept',
  'common.reject': 'Decline',
  'common.counter': 'Counter offer',
  'common.withdraw': 'Withdraw',
  'common.loading': 'Loading',
  'common.retry': 'Try again',
};

const sw: Dict = {
  'nav.market': 'Soko',
  'nav.sell': 'Uza mazao',
  'nav.listings': 'Mazao yangu',
  'nav.offers': 'Ofa',
  'nav.orders': 'Oda',
  'nav.admin': 'Usimamizi',
  'nav.signIn': 'Ingia',
  'nav.join': 'Fungua akaunti',
  'nav.signOut': 'Toka',
  'hero.title': 'Nunua na uza mazao kwa bei unazoziona wazi',
  'hero.body':
    'Ona mazao yaliuzwa kwa bei gani Uasin Gishu na Nandi mwezi huu. Kubaliana bei, lipa kwa M-Pesa, na mkulima analipwa bidhaa zikifika.',
  'hero.browse': 'Ona mazao yanayouzwa',
  'hero.sell': 'Uza mazao yako',
  'board.title': 'Bei za mwezi huu',
  'board.sold': 'Yaliyouzwa',
  'board.asking': 'Bei ya sasa',
  'board.none': 'Hakuna mauzo bado',
  'board.note': 'Bei za mauzo zinatoka kwa oda zilizokamilika siku 30 zilizopita. Bei ya sasa ni anachotaka muuzaji leo.',
  'market.title': 'Mazao yanayouzwa',
  'filter.crop': 'Zao',
  'filter.county': 'Kaunti',
  'filter.maxPrice': 'Bei ya juu kwa kg',
  'filter.sort': 'Panga kwa',
  'filter.all': 'Zote',
  'sort.newest': 'Mapya',
  'sort.priceAsc': 'Bei ya chini',
  'sort.priceDesc': 'Bei ya juu',
  'listing.available': 'yanapatikana',
  'listing.perKg': 'kwa kg',
  'listing.verified': 'Muuzaji amethibitishwa',
  'listing.harvest': 'Mavuno',
  'listing.makeOffer': 'Tuma ofa',
  'listing.signInToOffer': 'Ingia kama mnunuzi ili kutuma ofa',
  'listing.none': 'Hakuna mazao yanayolingana na vichujio hivyo bado.',
  'listing.clear': 'Futa vichujio',
  'offer.quantity': 'Unataka kg ngapi?',
  'offer.price': 'Bei yako kwa kg (KES)',
  'offer.delivery': 'Kuchukua',
  'offer.collect': 'Nitachukua mwenyewe',
  'offer.deliver': 'Niletewe',
  'offer.location': 'Mahali pa kuletewa',
  'offer.note': 'Ujumbe kwa muuzaji (si lazima)',
  'offer.send': 'Tuma ofa',
  'offer.sent': 'Ofa imetumwa',
  'offer.total': 'Thamani ya bidhaa',
  'auth.phone': 'Nambari ya simu',
  'auth.phoneOrEmail': 'Nambari ya simu au barua pepe',
  'auth.password': 'Nenosiri',
  'auth.fullName': 'Jina kamili',
  'auth.role': 'Nataka',
  'auth.farmer': 'Kuuza mazao',
  'auth.buyer': 'Kununua mazao',
  'auth.county': 'Kaunti',
  'auth.subCounty': 'Kaunti ndogo',
  'auth.signIn': 'Ingia',
  'auth.create': 'Fungua akaunti',
  'auth.haveAccount': 'Una akaunti tayari?',
  'auth.noAccount': 'Mgeni AgriLink?',
  'order.awaiting': 'Inasubiri malipo',
  'order.confirmed': 'Imelipwa',
  'order.fulfilment': 'Iko njiani',
  'order.fulfilled': 'Imepokelewa',
  'order.closed': 'Imekamilika',
  'order.cancelled': 'Imeghairiwa',
  'order.disputed': 'Tatizo limeripotiwa',
  'order.pay': 'Lipa kwa M-Pesa',
  'order.cancel': 'Ghairi oda',
  'order.dispatch': 'Weka kama imetumwa',
  'order.delivered': 'Weka uzito uliofikishwa',
  'order.confirmReceipt': 'Thibitisha umepokea',
  'order.report': 'Ripoti tatizo',
  'common.save': 'Hifadhi',
  'common.cancel': 'Ghairi',
  'common.accept': 'Kubali',
  'common.reject': 'Kataa',
  'common.counter': 'Pendekeza bei',
  'common.withdraw': 'Ondoa',
  'common.loading': 'Inapakia',
  'common.retry': 'Jaribu tena',
};

const dictionaries: Record<Lang, Dict> = { en, sw };
const KEY = 'agrilink.lang';

interface I18n {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string) => string;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem(KEY) === 'sw' ? 'sw' : 'en'));
  const setLang = useCallback((next: Lang) => {
    localStorage.setItem(KEY, next);
    document.documentElement.lang = next;
    setLangState(next);
  }, []);
  const t = useCallback((key: string) => dictionaries[lang][key] ?? en[key] ?? key, [lang]);
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useT(): I18n {
  const value = useContext(Ctx);
  if (!value) throw new Error('useT must be used inside I18nProvider');
  return value;
}
