/* Condensed from the Global & Local Investor Policy Report (Dec 2026), Parts A–C. */
window.STI_GUIDES = {
  residency: {
    residentCitizen: { rules: 'You have full access to domestic tax wrappers and products. Worldwide income is usually taxable at home. Foreign investments may need reporting (CRS exchanges data automatically between 100+ jurisdictions).',
      process: ['Complete local KYC with national ID and tax ID.', 'Open bank, broker/demat and (if relevant) pension accounts.', 'Fill tax-advantaged wrappers first.', 'Keep records for annual tax filing.'] },
    residentCitizenAbroad: { rules: 'You stay a resident citizen at home and act as a foreign investor in the market country: expect withholding on dividends (often reducible with treaty forms such as US W-8BEN), possible foreign-ownership caps and repatriation rules. Your home country taxes the worldwide result, usually with a foreign tax credit.',
      process: ['Check the market access route and minimums.', 'Complete broker KYC with passport, proof of address and home tax ID.', 'File treaty forms.', 'Report foreign holdings at home as required.'] },
    nonResidentCitizen: { rules: 'Tax residence usually follows where you live, but some countries (notably the US) tax citizens worldwide. Home-country brokers may restrict or close accounts; special account types often exist (e.g. India NRE/NRO + PIS, Pakistan Roshan Digital Account). Many domestic tax wrappers cannot be funded while non-resident. Watch double-tax treaties, exit/departure taxes and reporting in both countries.',
      process: ['Determine tax residency under both countries’ tests and the treaty tie-breaker.', 'Inform home-country banks and brokers of your change of status.', 'Use permitted non-resident accounts.', 'Obtain a Tax Residency Certificate to claim treaty rates.', 'File in both jurisdictions where required.'] },
    foreignInvestor: { rules: 'Access may be via international brokers, local custodians, ETFs or special regimes (e.g. China QFII/Stock Connect, India FPI, Brazil Res. 13). Expect withholding tax on dividends (often reducible with treaty forms such as US W-8BEN), possible foreign-ownership caps, and repatriation rules. Estate or inheritance taxes may apply to locally situated assets.',
      process: ['Check market access route and minimums.', 'Complete broker KYC with passport, proof of address and tax ID from your residence country.', 'File treaty forms.', 'Report foreign holdings at home as required.'] },
    foreignResident: { rules: 'You are usually taxed as a resident after meeting day-count or domicile tests; some countries offer special regimes for new arrivals (e.g. UK 4-year FIG regime, Spain Beckham regime). Your home country may still tax you (citizenship taxation) or levy exit taxes.',
      process: ['Obtain local tax ID and residence permit documentation.', 'Open local accounts; some products require minimum residence.', 'Plan for eventual departure: exit taxes and wrapper portability.'] }
  },
  status: {
    individual: 'Gains, dividends and interest taxed at individual rates. Use loss harvesting where allowed, hold assets long enough for preferential long-term rates, and place tax-inefficient assets inside wrappers.',
    joint: 'Some countries recognise family units (India HUF) or joint filing (US married filing jointly). Ownership determines who is taxed; gifting between family members may trigger clubbing/attribution rules.',
    retirement: 'Growth is tax-deferred or tax-free within limits; withdrawals may be taxed or penalised before qualifying age. Contribution caps and eligible investments vary.',
    entity: 'Corporate or trust tax rates apply; additional rules on passive income, controlled foreign companies, beneficial-ownership registers and enhanced KYC.',
    exempt: 'Charities, endowments and some sovereign or religious entities may be exempt; still subject to KYC, investment-policy restrictions and sometimes non-reclaimable foreign withholding.'
  },
  horizon: {
    short: 'Money needed soon: equity risk is generally unsuitable regardless of risk appetite.',
    medium: 'Some growth assets possible, with a glide path toward safety as the date approaches.',
    long: 'Time to recover from drawdowns: growth assets typically dominate for those who can tolerate volatility.'
  },
  assets: {
    equities: { what: 'Ownership stakes in companies; returns from price changes and dividends.', liq: 'High (listed)', risks: 'Market, company-specific, sector concentration, currency (foreign shares), liquidity in small caps.', process: 'Open broker/demat account → fund it → research (fundamentals, valuation, diversification) → place limit orders → hold in custody → track corporate actions → report gains and dividends for tax.', evidence: 'Over long horizons equities have historically delivered the highest returns of major asset classes but with deep drawdowns (often 30–50% in severe bear markets).' },
    funds: { what: 'Pooled, professionally managed or index-tracking portfolios.', liq: 'High (ETFs intraday, funds daily)', risks: 'Underlying market risk, tracking error, fees, domicile-specific tax issues (e.g. PFIC for US persons, exit tax in Ireland).', process: 'Choose index vs active → compare total expense ratio, tracking difference, domicile and distribution policy → buy via broker or fund platform (direct plans where available) → automate contributions → rebalance.', evidence: 'SPIVA scorecards show most active funds lag their benchmarks over long periods, supporting low-cost index cores.' },
    bonds: { what: 'Loans to governments or companies paying interest.', liq: 'Medium', risks: 'Interest-rate (duration), credit/default, inflation, liquidity, currency.', process: 'Decide duration and credit quality → buy via retail government channels (e.g. TreasuryDirect, RBI Retail Direct, Tesouro Direto, Singapore Savings Bonds) or broker/bond funds → ladder maturities → track coupons for tax.', evidence: 'High-quality government bonds have often cushioned equity sell-offs, but in inflationary shocks (e.g. 2022) both fell together.' },
    cash: { what: 'Savings and term deposits, money-market funds.', liq: 'Very high', risks: 'Inflation eroding purchasing power; bank failure above deposit insurance limits.', process: 'Keep emergency fund (commonly 3–12 months of expenses) → spread across insured institutions → compare real (after-inflation, after-tax) yields.', evidence: 'Cash protects nominal value but has often delivered near-zero or negative real returns over long periods.' },
    realEstate: { what: 'Physical property or listed real-estate investment trusts.', liq: 'Low (direct), High (listed REITs)', risks: 'Leverage, illiquidity, concentration, regulation (foreign ownership limits, stamp duties), interest rates.', process: 'Direct: due diligence, title checks, financing, stamp duty/registration, rental tax filing. REITs: buy via broker like equities.', evidence: 'Listed REITs behave partly like equities in the short run; direct property returns depend heavily on leverage and local markets.' },
    gold: { what: 'Physical gold, gold ETFs, sovereign gold bonds where offered, commodity futures/ETFs.', liq: 'High (ETFs), Medium (physical)', risks: 'No cash flow (gold), roll costs (futures), storage, tax treatment can differ from equities.', process: 'Choose form (ETF, physical, government scheme) → check purity and storage → size as diversifier (often a small allocation).', evidence: 'Gold has at times hedged currency debasement and crises but can underperform for long stretches.' },
    derivatives: { what: 'Futures and options for hedging or speculation.', liq: 'High for major contracts', risks: 'Leverage, total loss, margin calls, complexity. SEBI’s 2023 and 2024 studies found roughly 9 in 10 individual equity F&O traders lost money.', process: 'Appropriateness/knowledge test → margin account → hedging purpose defined → strict position limits → daily monitoring.', evidence: 'Regulator studies across markets consistently show most retail derivative traders lose money.' },
    crypto: { what: 'Bitcoin, ether, stablecoins, tokens; spot ETFs in some markets.', liq: 'High on major venues, variable elsewhere', risks: 'Extreme volatility, exchange failure, hacks, fraud, regulatory change, tax complexity.', process: 'Confirm legality → use licensed platforms or regulated ETFs → secure custody → keep transaction records for tax → size as speculative allocation.', evidence: 'Drawdowns of 70%+ have occurred repeatedly; regulators warn investors should be prepared to lose all money invested.' },
    retirement: { what: 'Tax-advantaged pension and retirement accounts (401(k), IRA, SIPP, NPS, CPF/SRS, superannuation, PRS, etc.).', liq: 'Low (locked until retirement age)', risks: 'Lock-in, rule changes, investment choice risk.', process: 'Capture employer match first → choose default or self-select funds → set contribution rates → review glide path.', evidence: 'Tax relief and employer contributions often provide the highest guaranteed ‘return’ available to savers.' },
    private: { what: 'Private equity, venture capital, private credit, hedge funds, AIFs, PMS.', liq: 'Very low', risks: 'Illiquidity, high fees, valuation opacity, eligibility thresholds (accredited/qualified investor rules).', process: 'Confirm eligibility → due diligence on manager, fees, lock-ups → commit capital over time → monitor capital calls.', evidence: 'Reported outperformance is sensitive to fees, selection and valuation methods; dispersion between managers is very wide.' }
  },
  crossBorder: [
    ['Residence vs source taxation', 'Your residence country usually taxes worldwide income; the source country may withhold tax on dividends and interest.'],
    ['Double-tax treaties', 'Reduce withholding (commonly to 10–15% on dividends) and allocate taxing rights; claim them with forms such as the US W-8BEN or a Tax Residency Certificate.'],
    ['Foreign tax credits', 'Your residence country typically credits tax withheld abroad, up to the domestic tax due.'],
    ['Automatic exchange', 'CRS and FATCA share account information between tax authorities; undeclared foreign accounts are increasingly detected.'],
    ['Citizenship-based taxation', 'The United States taxes citizens wherever they live; US persons should avoid most non-US funds (PFIC rules).'],
    ['Estate and inheritance taxes', 'Some countries tax locally situated assets of non-residents (e.g. US estate tax on US-situs assets above $60,000 for non-residents).'],
    ['Exit taxes', 'Canada, Australia (for some assets), several EU states and others may tax unrealised gains when you emigrate.']
  ],
  evidence: [
    'Morningstar’s Mind the Gap 2026 found investors earned 8.7% a year versus 9.9% for the funds they owned over ten years to 2025: a 1.2-point annual gap from mistimed trades.',
    'SPIVA scorecards show most active funds underperform benchmarks over long periods (79% of US large-cap funds in 2025).',
    'Regulator studies (e.g. SEBI 2024) show the large majority of retail derivative traders lose money.',
    'Practical implications: keep costs low, diversify, automate contributions, rebalance mechanically, avoid leverage you do not understand.'
  ],
  redFlags: 'Guaranteed or unusually high returns; pressure to act immediately; unregistered firms or ‘finfluencers’; requests to send money to personal accounts or crypto wallets; trading groups on messaging apps promising tips; recovery-room scams targeting previous victims. Verify on the regulator’s register and warning lists (e.g. FCA Warning List, SEBI intermediary search, SEC Investor.gov, IOSCO I-SCAN).',
  process: [
    ['Financial foundation', 'Emergency fund, insurance, high-interest debt cleared', 'Prevents forced selling in downturns'],
    ['Goals and horizon', 'Define each goal, amount and date', 'Horizon drives how much risk is appropriate'],
    ['Risk profile', 'Separate risk tolerance (emotional) from risk capacity (financial)', 'Mismatch is the main cause of panic selling'],
    ['Investment Policy Statement', 'Write target allocation, rebalancing bands, exit rules', 'A written plan reduces behaviour-driven losses'],
    ['Choose accounts', 'Use tax-advantaged wrappers first', 'Tax drag compounds over time'],
    ['Select instruments', 'Low-cost diversified core; satellites only with a clear thesis', 'Costs and diversification are the most reliable controllable factors'],
    ['Execute', 'Licensed broker, limit orders, staged entry if anxious', 'Execution costs and errors'],
    ['Monitor and rebalance', 'Review quarterly or annually; rebalance when bands are breached', 'Keeps risk aligned with plan'],
    ['Tax and reporting', 'Keep records; file on time; claim treaty relief', 'Avoids penalties and double taxation'],
    ['Review life changes', 'Marriage, children, relocation, retirement', 'Persona changes require plan changes']
  ]
};
