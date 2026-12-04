/*
 * SmartTaxOnInvestment – tax parameter table.
 *
 * Primary source: "Global & Local Investor Policy Report", Edition December 2026, Part D (country chapters).
 * Every rate is a percentage. Arrays of three are [lower, middle, top] income brackets for a resident individual;
 * a single number means the rate does not depend on income.
 *
 * Fields
 *   eqLT / eqST   capital-gains rate on listed shares held at least / less than ltY years (ltY 0 = no distinction)
 *   div / int     dividend and interest/ordinary-income rate for a resident individual
 *   divForeign    rate on foreign dividends when it differs from domestic (e.g. no franking credit)
 *   crypto        { rate } | { cgt:true } (same as shares) | { banned:true } | { rate, zeroAfterYears } | { rate, zeroUntilYear }
 *   nr            what the MARKET country charges a non-resident: cgt (listed shares), div (statutory WHT),
 *                 treaty (typical treaty WHT with W-8BEN / TRC), int (WHT on interest)
 *   tx            transaction taxes in the MARKET: { buy:{asset:%}, sell:{asset:%} } on gross value
 *   corp          corporate/entity rate used for the "Trust / company / entity" category
 *   assets        per-asset overrides for residents (funds exit tax, gold holding period, etc.)
 *   annual        annual tax on value for residents: { growth:%, savings:% } (deemed-return or wealth taxes)
 *   foreign       residence rate on FOREIGN-market returns when it differs ({ gain, inc })
 *   foreignAnnual annual % of value on foreign financial assets (e.g. Italy IVAFE)
 *   isk           annual % of value inside the national tax wrapper (Sweden ISK) for the retirement category
 *   fif           New Zealand foreign investment fund rule (5% fair dividend rate on foreign shares)
 *   realGains     only the inflation-adjusted gain is taxed (Israel)
 *   citizenTax    taxes its citizens wherever they live (United States)
 *   exitTax       departure / deemed-disposal tax on emigration
 *   controls      { level: none|limit|restricted, note } outbound capital controls for residents
 *   access        note on the route a foreign investor uses to enter the market
 *   infl          ASSUMPTION (not from the report): expected inflation %; currency drift is derived from it (PPP)
 *   est           fields whose numbers are illustrative estimates where the report says "marginal rate",
 *                 "verify" or gives no figure. They are editable in the Assumptions tab.
 */
(function (root) {
  const C = {
    US: { eqLT: [0, 15, 23.8], eqST: [12, 24, 40.8], ltY: 1, div: [0, 15, 23.8], int: [12, 24, 40.8],
      crypto: { cgt: true }, nr: { cgt: 0, div: 30, treaty: 15, int: 0 }, corp: 21,
      assets: { gold: { lt: [15, 28, 31.8] } },
      citizenTax: true, exitTax: true, controls: { level: 'none', note: 'No capital controls.' },
      access: 'Open access through US or international brokers; file W-8BEN for treaty withholding.',
      infl: 2.6, est: ['eqST', 'int', 'nr.int', 'assets.gold'] },
    CA: { eqLT: [10, 15.5, 26.8], eqST: [10, 15.5, 26.8], ltY: 0, div: [0, 20, 39.3], int: [20, 31, 53.5],
      divForeign: [20, 31, 53.5], crypto: { cgt: true }, nr: { cgt: 0, div: 25, treaty: 15, int: 0 }, corp: 26.5,
      exitTax: true, controls: { level: 'none', note: 'No capital controls; Form T1135 above C$100,000 of foreign property.' },
      access: 'Open; TSX, TSX Venture, Cboe Canada.', infl: 2.2, est: ['eqLT', 'eqST', 'div', 'int', 'corp'] },
    MX: { eqLT: 10, eqST: 10, ltY: 0, div: 10, int: [10, 20, 30], crypto: { rate: [10, 20, 35] },
      nr: { cgt: 10, div: 10, treaty: 10, int: 10 }, corp: 30,
      controls: { level: 'none', note: 'No capital controls; SIC lets residents buy listed foreign securities locally.' },
      access: 'Listed shares via authorised brokers (casas de bolsa); CETES via cetesdirecto.', infl: 4,
      est: ['int', 'crypto', 'nr.int'] },
    BR: { eqLT: 15, eqST: 15, ltY: 0, div: [0, 0, 10], int: 15, crypto: { rate: 15 },
      nr: { cgt: 0, div: 10, treaty: 10, int: 15 }, corp: 34,
      assets: { bonds: { incByYears: [[0.5, 22.5], [1, 20], [2, 17.5], [99, 15]] }, cash: { incByYears: [[0.5, 22.5], [1, 20], [2, 17.5], [99, 15]] } },
      foreign: { gain: 15, inc: 15 },
      controls: { level: 'limit', note: 'Residents may invest abroad; declare foreign assets to Banco Central (CBE) above thresholds; offshore income taxed at 15% annually (2024 law).' },
      access: 'Foreign investors register under CVM Resolution 13 via a local representative and custodian.', infl: 4.5,
      est: ['div', 'nr.div'] },
    GB: { eqLT: [18, 24, 24], eqST: [18, 24, 24], ltY: 0, div: [10.75, 35.75, 39.35], int: [20, 40, 45], crypto: { cgt: true },
      nr: { cgt: 0, div: 0, treaty: 0, int: 20 }, corp: 25, tx: { buy: { equities: 0.5 } },
      controls: { level: 'none', note: 'No capital controls; offshore funds without reporting-fund status taxed as income on disposal.' },
      access: 'Open; London Stock Exchange (Main Market, AIM), gilts via the DMO.', infl: 3.2, est: ['int', 'nr.int'] },
    IE: { eqLT: 33, eqST: 33, ltY: 0, div: [24, 44, 52], int: 33, crypto: { cgt: true },
      nr: { cgt: 0, div: 25, treaty: 15, int: 20 }, corp: 25,
      assets: { funds: { gain: 38, inc: 38, deemedEvery: 8 } },
      controls: { level: 'none', note: 'No controls; offshore fund rules apply.' }, access: 'Euronext Dublin; EU markets.',
      infl: 2.2, est: ['div', 'nr.int', 'corp'] },
    DE: { eqLT: 26.375, eqST: 26.375, ltY: 0, div: 26.375, int: 26.375,
      crypto: { rate: [14, 42, 47.5], zeroAfterYears: 1 }, nr: { cgt: 0, div: 26.375, treaty: 15, int: 0 }, corp: 29.9,
      assets: { funds: { gain: 18.46, inc: 26.375 } },
      controls: { level: 'none', note: 'No controls; foreign funds taxed under the Investment Tax Act.' },
      access: 'Xetra/Frankfurt and regional exchanges.', infl: 2.2, est: ['crypto', 'corp'] },
    FR: { eqLT: 31.4, eqST: 31.4, ltY: 0, div: 31.4, int: 31.4, crypto: { rate: 30 },
      nr: { cgt: 0, div: 12.8, treaty: 12.8, int: 0 }, corp: 25,
      controls: { level: 'none', note: 'No controls; foreign accounts declared annually (form 3916).' },
      access: 'Euronext Paris.', infl: 1.5, est: ['eqLT', 'eqST', 'div', 'int'] },
    NL: { eqLT: 0, eqST: 0, ltY: 0, div: 0, int: 0, crypto: { rate: 0 },
      annual: { growth: 2.12, savings: 0.52 },
      nr: { cgt: 0, div: 15, treaty: 15, int: 0 }, corp: 25.8,
      controls: { level: 'none', note: 'No controls.' }, access: 'Euronext Amsterdam.', infl: 2.8,
      est: ['annual', 'corp'] },
    CH: { eqLT: 0, eqST: 0, ltY: 0, div: [20, 30, 40], int: [20, 30, 40], crypto: { rate: 0 },
      annual: { growth: 0.3, savings: 0.3 },
      nr: { cgt: 0, div: 35, treaty: 15, int: 35 }, corp: 14.6,
      controls: { level: 'none', note: 'No controls.' }, access: 'SIX Swiss Exchange, BX Swiss.', infl: 0.6,
      est: ['div', 'int', 'annual', 'corp'] },
    ES: { eqLT: [19, 23, 30], eqST: [19, 23, 30], ltY: 0, div: [19, 23, 30], int: [19, 23, 30], crypto: { cgt: true },
      nr: { cgt: 19, cgtTreaty: 0, div: 19, treaty: 15, int: 19 }, corp: 25,
      controls: { level: 'none', note: 'Modelo 720 foreign asset declaration.' }, access: 'BME (SIX group).', infl: 2.5,
      est: ['nr.cgtTreaty'] },
    IT: { eqLT: 26, eqST: 26, ltY: 0, div: 26, int: 26, crypto: { rate: 33 },
      assets: { bonds: { inc: 12.5, gain: 12.5 } }, foreignAnnual: 0.2,
      nr: { cgt: 0, div: 26, treaty: 15, int: 26 }, corp: 24,
      controls: { level: 'none', note: 'Quadro RW foreign asset reporting; IVAFE tax on foreign financial assets.' },
      access: 'Euronext Milan, MOT bond market.', infl: 1.8, est: ['foreignAnnual', 'nr.int'] },
    SE: { eqLT: 30, eqST: 30, ltY: 0, div: 30, int: 30, crypto: { rate: 30 }, isk: 1.07,
      nr: { cgt: 0, div: 30, treaty: 15, int: 0 }, corp: 20.6,
      controls: { level: 'none', note: 'No controls.' }, access: 'Nasdaq Stockholm.', infl: 1.5, est: ['isk', 'corp'] },
    AE: { eqLT: 0, eqST: 0, ltY: 0, div: 0, int: 0, crypto: { rate: 0 },
      nr: { cgt: 0, div: 0, treaty: 0, int: 0 }, corp: 9,
      controls: { level: 'none', note: 'No controls; residents may still be taxable by their country of citizenship (e.g. US citizens).' },
      access: 'DFM, ADX, Nasdaq Dubai; foreign-ownership limits per company.', infl: 2.2, est: [] },
    SA: { eqLT: 0, eqST: 0, ltY: 0, div: 0, int: 0, crypto: { rate: 0, restricted: true },
      nr: { cgt: 0, div: 5, treaty: 5, int: 5 }, corp: 20,
      controls: { level: 'none', note: 'No significant controls.' },
      access: 'QFI regime, swaps, ETFs and progressively broader direct access; foreign-ownership limits per company.',
      infl: 2, est: ['eqLT', 'nr.int', 'corp'], note: 'Saudi and GCC nationals pay zakat (2.5% on zakat base) instead of income tax; non-GCC foreigners may face income tax on some gains (verify).' },
    ZA: { eqLT: [10.4, 14.4, 18], eqST: [10.4, 14.4, 18], ltY: 0, div: 20, int: [26, 36, 45], crypto: { cgt: true },
      nr: { cgt: 0, div: 20, treaty: 15, int: 15 }, corp: 27,
      controls: { level: 'limit', note: 'Exchange control: single discretionary allowance and foreign investment allowance per adult per year via SARB authorised dealers.' },
      access: 'JSE, A2X.', infl: 4.5, est: ['eqLT', 'eqST', 'int'] },
    NG: { eqLT: [15, 21, 25], eqST: [15, 21, 25], ltY: 0, div: 10, int: 10, crypto: { rate: [15, 21, 25] },
      nr: { cgt: 10, div: 10, treaty: 7.5, int: 10 }, corp: 30,
      controls: { level: 'limit', note: 'FX availability historically constrained; CBN reforms ongoing.' },
      access: 'Foreign portfolio investors need a Certificate of Capital Importation (CCI) to repatriate.', infl: 20,
      est: ['eqLT', 'eqST', 'crypto', 'nr.cgt', 'nr.treaty'] },
    KE: { eqLT: 15, eqST: 15, ltY: 0, div: 5, int: 15, crypto: { rate: 15 },
      assets: { bonds: { inc: 0 } },
      nr: { cgt: 15, div: 15, treaty: 10, int: 15 }, corp: 30,
      controls: { level: 'none', note: 'Liberal regime.' }, access: 'Nairobi Securities Exchange; DhowCSD for government securities.',
      infl: 5, est: ['int', 'crypto', 'nr.div', 'nr.treaty', 'nr.cgt'] },
    IN: { eqLT: [13, 13, 14.95], eqST: [20.8, 20.8, 23.92], ltY: 1, div: [5.2, 20.8, 35.88], int: [5.2, 20.8, 35.88],
      crypto: { rate: 31.2 },
      assets: { gold: { ltY: 2 }, realEstate: { ltY: 2 }, bonds: { gain: [5.2, 20.8, 35.88], ltY: 99 }, derivatives: { gain: [5.2, 20.8, 35.88] } },
      nr: { cgt: { lt: 13, st: 20.8 }, div: 20.8, treaty: 15, int: 20.8, citizenCashExempt: true }, corp: 25.17,
      controls: { level: 'limit', note: 'Liberalised Remittance Scheme: up to USD 250,000 per financial year for residents; TCS above thresholds.' },
      access: 'NRIs via NRE/NRO accounts and the Portfolio Investment Scheme; FPIs register with SEBI via a designated depository participant.',
      infl: 4.5, est: ['div', 'int', 'nr.treaty'] },
    PK: { eqLT: 15, eqST: 15, ltY: 0, div: 15, int: 15, crypto: { rate: 15 },
      nr: { cgt: 15, div: 15, treaty: 15, int: 10 }, corp: 29,
      controls: { level: 'restricted', note: 'Foreign investment by residents restricted by SBP FX rules.' },
      access: 'Roshan Digital Accounts for overseas Pakistanis (PSX, Naya Pakistan Certificates, property).', infl: 7,
      est: ['int', 'crypto', 'nr.int'] },
    BD: { eqLT: [0, 0, 15], eqST: [0, 0, 15], ltY: 0, div: 10, int: 10, crypto: { banned: true },
      nr: { cgt: 0, div: 20, treaty: 15, int: 20 }, corp: 27.5,
      controls: { level: 'restricted', note: 'Outbound portfolio investment by residents tightly restricted.' },
      access: 'NRBs invest via NITA accounts and Wage Earner Development Bonds.', infl: 8.5,
      est: ['eqLT', 'eqST', 'nr.div', 'nr.int'] },
    SG: { eqLT: 0, eqST: 0, ltY: 0, div: 0, int: 0, crypto: { rate: 0 },
      nr: { cgt: 0, div: 0, treaty: 0, int: 0 }, corp: 17,
      controls: { level: 'none', note: 'No controls.' }, access: 'SGX; Singapore Savings Bonds and T-bills.', infl: 1.5, est: [] },
    HK: { eqLT: 0, eqST: 0, ltY: 0, div: 0, int: 0, crypto: { rate: 0 },
      nr: { cgt: 0, div: 0, treaty: 0, int: 0 }, corp: 16.5,
      controls: { level: 'none', note: 'No controls.' }, access: 'HKEX; Stock Connect, Bond Connect, Swap Connect.', infl: 2, est: [] },
    CN: { eqLT: 0, eqST: 0, ltY: 0, div: 0, int: 0, crypto: { banned: true },
      assets: { equities: { incShort: 10 } },
      foreign: { gain: 20, inc: 20 },
      nr: { cgt: 0, div: 10, treaty: 10, int: 10 }, corp: 25,
      controls: { level: 'restricted', note: 'Individual FX purchase quota USD 50,000 per year; outbound investment via QDII funds and Southbound Connect.' },
      access: 'QFII/RQFII, Stock Connect, Bond Connect, CIBM Direct.', infl: 0.8, est: ['int', 'foreign', 'nr.int'] },
    JP: { eqLT: 20.315, eqST: 20.315, ltY: 0, div: 20.315, int: 20.315, crypto: { rate: [15, 33, 55] },
      nr: { cgt: 0, div: 15.315, treaty: 15, int: 15.315 }, corp: 30.6,
      controls: { level: 'none', note: 'No controls.' }, access: 'Tokyo Stock Exchange; Osaka Exchange derivatives.', infl: 2.2,
      est: ['crypto', 'corp'] },
    KR: { eqLT: 0, eqST: 0, ltY: 0, div: [15.4, 15.4, 49.5], int: [15.4, 15.4, 49.5], crypto: { rate: 22 },
      tx: { sell: { equities: 0.2 } }, foreign: { gain: 22 },
      nr: { cgt: 0, div: 22, treaty: 15, int: 22 }, corp: 24,
      controls: { level: 'none', note: 'Liberal for individuals with reporting.' },
      access: 'KRX (KOSPI, KOSDAQ); foreign investor registration abolished 2023; omnibus accounts permitted.', infl: 2,
      est: ['div', 'crypto', 'tx', 'foreign', 'nr.div', 'nr.int'] },
    AU: { eqLT: [16, 19.5, 23.5], eqST: [32, 39, 47], ltY: 1, div: [3, 13, 24.3], divForeign: [32, 39, 47], int: [32, 39, 47],
      crypto: { cgt: true }, nr: { cgt: 0, div: 30, treaty: 15, int: 10 }, corp: 30, exitTax: true,
      controls: { level: 'none', note: 'No controls; foreign income taxable for residents.' }, access: 'ASX, Cboe Australia.', infl: 3,
      est: ['eqLT', 'eqST', 'div', 'int', 'nr.int'] },
    NZ: { eqLT: 0, eqST: 0, ltY: 0, div: [0, 6.9, 15.3], divForeign: [17.5, 33, 39], int: [17.5, 33, 39], crypto: { rate: [17.5, 33, 39] },
      fif: { rate: 5, marg: [17.5, 33, 39] },
      nr: { cgt: 0, div: 30, treaty: 15, int: 15 }, corp: 28,
      controls: { level: 'none', note: 'No controls.' }, access: 'NZX.', infl: 2.5, est: ['div', 'int', 'crypto', 'fif.marg', 'nr.int'] },
    ID: { eqLT: 0, eqST: 0, ltY: 0, div: 10, int: 20, crypto: { rate: 0 },
      tx: { sell: { equities: 0.1, funds: 0.1 } }, assets: { bonds: { inc: 10 } },
      nr: { cgt: 0, div: 20, treaty: 10, int: 20 }, corp: 22,
      controls: { level: 'none', note: 'Liberal with reporting.' }, access: 'Indonesia Stock Exchange; foreign-ownership limits in some sectors.',
      infl: 2.8, est: ['int', 'assets.bonds', 'crypto', 'nr.int'] },
    MY: { eqLT: 0, eqST: 0, ltY: 0, div: [0, 0, 2], int: 0, crypto: { rate: 0 },
      nr: { cgt: 0, div: 0, treaty: 0, int: 0 }, corp: 24,
      controls: { level: 'none', note: 'Residents with no domestic borrowing can invest abroad freely; limits for those with borrowing.' },
      access: 'Bursa Malaysia; open market.', infl: 2, est: ['int', 'crypto'] },
    PH: { eqLT: 0, eqST: 0, ltY: 0, div: 10, int: 20, crypto: { rate: [15, 25, 35] },
      tx: { sell: { equities: 0.1 } }, nr: { cgt: 0, div: 25, treaty: 15, int: 20 }, corp: 25,
      controls: { level: 'limit', note: 'BSP rules on outward investment registration.' },
      access: 'Philippine Stock Exchange; foreign-ownership limits in certain sectors.', infl: 3.5,
      est: ['crypto', 'nr.div', 'nr.treaty'] },
    TH: { eqLT: 0, eqST: 0, ltY: 0, div: 10, int: 15, crypto: { rate: [10, 25, 35], zeroUntilYear: 2029 },
      foreign: { gain: [10, 25, 35], inc: [10, 25, 35] },
      nr: { cgt: 0, div: 10, treaty: 10, int: 15 }, corp: 20,
      controls: { level: 'none', note: 'Foreign-sourced income remitted to Thailand by residents taxable from 2024 (relief discussed for 2026+), verify.' },
      access: 'Stock Exchange of Thailand; foreign-ownership limits (NVDRs give economic exposure).', infl: 1,
      est: ['int', 'crypto', 'foreign'] },
    VN: { eqLT: 0, eqST: 0, ltY: 0, div: 5, int: 0, crypto: { rate: 0 },
      tx: { sell: { equities: 0.1, funds: 0.1 } }, assets: { bonds: { inc: 5 } },
      nr: { cgt: 0, div: 5, treaty: 5, int: 5 }, corp: 20,
      controls: { level: 'restricted', note: 'Outbound investment restricted for individuals.' },
      access: 'HOSE, HNX, UPCoM; trading code required; foreign-ownership limits.', infl: 3.5,
      est: ['int', 'assets.bonds', 'crypto'] },
    IL: { eqLT: [25, 25, 30], eqST: [25, 25, 30], ltY: 0, div: [25, 25, 30], int: [25, 25, 30], crypto: { rate: [25, 25, 30] },
      realGains: true, nr: { cgt: 0, div: 25, treaty: 15, int: 25 }, corp: 23,
      controls: { level: 'none', note: 'No controls.' }, access: 'Tel Aviv Stock Exchange.', infl: 3, est: ['int', 'nr.int'] },
    TR: { eqLT: 0, eqST: 0, ltY: 0, div: 15, int: 15, crypto: { rate: 0 },
      nr: { cgt: 0, div: 15, treaty: 10, int: 10 }, corp: 25,
      controls: { level: 'limit', note: 'Some FX conversion measures; macroprudential rules change frequently.' },
      access: 'Borsa Istanbul; open access, high inflation and FX risk.', infl: 30,
      est: ['int', 'crypto', 'nr.treaty', 'nr.int'] },
    XX: { eqLT: [10, 15, 20], eqST: [20, 30, 35], ltY: 1, div: [10, 15, 25], int: [10, 20, 30], crypto: { rate: [10, 20, 30] },
      nr: { cgt: 0, div: 15, treaty: 10, int: 10 }, corp: 25,
      controls: { level: 'none', note: 'Check capital controls and foreign-asset reporting obligations.' },
      access: 'Identify the main exchange, government bond retail channels and fund distribution channels.', infl: 4,
      est: ['eqLT', 'eqST', 'div', 'int', 'crypto', 'nr', 'corp'] }
  };

  /* Asset classes from Part B. real = assumed long-run REAL total return % (local currency, after typical fees);
     yield = share of the nominal return paid out as income each year (% of value) or 'all'. */
  const ASSETS = [
    { id: 'equities', name: 'Equities (direct shares)', short: 'Equities', risk: 'High', riskN: 4, real: 5, yield: 2, kind: 'growth' },
    { id: 'funds', name: 'Mutual funds / ETFs', short: 'Funds / ETFs', risk: 'Varies by fund', riskN: 3, real: 4.7, yield: 1.8, kind: 'growth' },
    { id: 'bonds', name: 'Government & corporate bonds', short: 'Bonds', risk: 'Low to medium', riskN: 2, real: 1.5, yield: 'all', kind: 'defensive' },
    { id: 'cash', name: 'Bank deposits / cash', short: 'Cash', risk: 'Very low', riskN: 1, real: 0.5, yield: 'all', kind: 'cash' },
    { id: 'realEstate', name: 'Real estate (REITs)', short: 'Real estate', risk: 'Medium to high', riskN: 3, real: 4, yield: 4, kind: 'growth' },
    { id: 'gold', name: 'Gold & commodities', short: 'Gold', risk: 'Medium to high', riskN: 3, real: 1.5, yield: 0, kind: 'defensive' },
    { id: 'derivatives', name: 'Derivatives (F&O)', short: 'Derivatives', risk: 'Very high', riskN: 5, real: 0, yield: 0, kind: 'growth' },
    { id: 'crypto', name: 'Crypto-assets', short: 'Crypto', risk: 'Very high', riskN: 5, real: 6, yield: 0, kind: 'growth' },
    { id: 'retirement', name: 'Retirement / pension products', short: 'Pension', risk: 'Varies', riskN: 2, real: 4, yield: 2, kind: 'growth' },
    { id: 'private', name: 'Private markets / alternatives', short: 'Private', risk: 'High', riskN: 4, real: 7, yield: 0, kind: 'growth' }
  ];

  const STATUSES = [
    { id: 'individual', name: 'Individual', long: 'Individual (taxable account)' },
    { id: 'joint', name: 'Joint / family', long: 'Joint / family unit (e.g. HUF, joint account)' },
    { id: 'retirement', name: 'Retirement wrapper', long: 'Retirement / tax-advantaged account' },
    { id: 'entity', name: 'Trust / company', long: 'Trust / company / entity' },
    { id: 'exempt', name: 'Tax-exempt', long: 'Tax-exempt / charity / special status' }
  ];

  /* Part C.3 illustrative allocation ranges [growth, defensive, cash] as [min,max]. */
  const ALLOC = {
    conservative: { short: [[0, 10], [30, 60], [60, 100]], medium: [[10, 30], [50, 75], [5, 25]], long: [[25, 45], [45, 70], [5, 15]] },
    moderate: { short: [[0, 20], [40, 70], [30, 60]], medium: [[30, 55], [35, 60], [5, 15]], long: [[50, 70], [25, 45], [0, 10]] },
    aggressive: { short: [[0, 30], [40, 70], [20, 50]], medium: [[50, 75], [20, 45], [0, 10]], long: [[70, 95], [5, 25], [0, 10]] }
  };

  const RISK = {
    conservative: { name: 'Conservative', text: 'Priority is capital preservation; tolerance for drawdowns is low (e.g. would be uncomfortable with a 10% fall).', maxRisk: 2 },
    moderate: { name: 'Moderate', text: 'Balance of growth and stability; can tolerate drawdowns of perhaps 15–25%.', maxRisk: 4 },
    aggressive: { name: 'Aggressive', text: 'Priority is long-term growth; can tolerate drawdowns of 30–50% without selling.', maxRisk: 5 }
  };

  const data = { COUNTRIES: C, ASSETS, STATUSES, ALLOC, RISK, EDITION: 'December 2026', BASE_YEAR: 2026 };
  if (typeof module !== 'undefined' && module.exports) module.exports = data; else root.STI_DATA = data;
})(typeof window !== 'undefined' ? window : globalThis);
