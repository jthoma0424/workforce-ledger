/* Ledgerwise TB — tax form catalog
 * Line references follow the 2024/2025 federal forms. Review each year when IRS revises forms.
 * Destinations: "7" = page 1 line, "K:4" = Schedule K line, "L:1" = Schedule L line,
 * "ND" = nondeductible (Sch K memo line / M-1 add-back), "TE" = tax-exempt income,
 * "X:Sch B" = reported outside this return, "NA" = not applicable to this entity type.
 */
const FORMS = {
  S: { id: 'S', short: '1120-S', name: 'Form 1120-S', entity: 'S corporation', ndLine: 'K:16c', reLine: '24', incomeLine: '22', retIncLabel: 'Sch K line 18 income (loss)' },
  P: { id: 'P', short: '1065', name: 'Form 1065', entity: 'Partnership / LLC', ndLine: 'K:18c', reLine: '21', incomeLine: '23', retIncLabel: 'Analysis of Net Income, line 1' },
  C: { id: 'C', short: '1120', name: 'Form 1120', entity: 'C corporation', ndLine: 'ND', reLine: '25', incomeLine: '28', retIncLabel: 'Line 28 taxable income before NOL & special deductions' },
  I: { id: 'I', short: '1040', name: 'Form 1040', entity: 'Individual / household', indiv: true },
  E: { id: 'E', short: 'Sch C', name: 'Schedule C (Form 1040)', entity: 'Sole proprietor / SMLLC', ndLine: 'ND', reLine: null, incomeLine: '31', retIncLabel: 'Line 31 net profit (loss)' },
};

const sum = (v, keys) => keys.reduce((a, k) => a + (v[k] || 0), 0);

/* Page 1 lines. [line, label, sign | calcFn]. sign -1 = income (credit shown positive), +1 = deduction. */
const PAGE1 = {
  S: [
    ['1a', 'Gross receipts or sales', -1], ['1b', 'Returns and allowances', 1],
    ['1c', 'Balance', v => v['1a'] - v['1b']], ['2', 'Cost of goods sold (Form 1125-A)', 1],
    ['3', 'Gross profit', v => v['1c'] - v['2']], ['4', 'Net gain (loss) from Form 4797, Part II', -1],
    ['5', 'Other income (loss)', -1], ['6', 'Total income (loss)', v => sum(v, ['3', '4', '5'])],
    ['7', 'Compensation of officers (Form 1125-E)', 1], ['8', 'Salaries and wages', 1], ['9', 'Repairs and maintenance', 1],
    ['10', 'Bad debts', 1], ['11', 'Rents', 1], ['12', 'Taxes and licenses', 1], ['13', 'Interest', 1],
    ['14', 'Depreciation (Form 4562)', 1], ['15', 'Depletion', 1], ['16', 'Advertising', 1],
    ['17', 'Pension, profit-sharing, etc., plans', 1], ['18', 'Employee benefit programs', 1],
    ['19', 'Energy efficient commercial buildings deduction', 1], ['20', 'Other deductions (statement)', 1],
    ['21', 'Total deductions', v => sum(v, ['7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20'])],
    ['22', 'Ordinary business income (loss)', v => v['6'] - v['21']],
  ],
  P: [
    ['1a', 'Gross receipts or sales', -1], ['1b', 'Returns and allowances', 1],
    ['1c', 'Balance', v => v['1a'] - v['1b']], ['2', 'Cost of goods sold (Form 1125-A)', 1],
    ['3', 'Gross profit', v => v['1c'] - v['2']], ['4', 'Ordinary income (loss) from other partnerships, estates, trusts', -1],
    ['5', 'Net farm profit (loss)', -1], ['6', 'Net gain (loss) from Form 4797, Part II', -1], ['7', 'Other income (loss)', -1],
    ['8', 'Total income (loss)', v => sum(v, ['3', '4', '5', '6', '7'])],
    ['9', 'Salaries and wages (other than to partners)', 1], ['10', 'Guaranteed payments to partners', 1],
    ['11', 'Repairs and maintenance', 1], ['12', 'Bad debts', 1], ['13', 'Rent', 1], ['14', 'Taxes and licenses', 1],
    ['15', 'Interest', 1], ['16a', 'Depreciation (Form 4562)', 1], ['17', 'Depletion', 1], ['18', 'Retirement plans, etc.', 1],
    ['19', 'Employee benefit programs', 1], ['20', 'Energy efficient commercial buildings deduction', 1],
    ['21', 'Other deductions (statement)', 1],
    ['22', 'Total deductions', v => sum(v, ['9', '10', '11', '12', '13', '14', '15', '16a', '17', '18', '19', '20', '21'])],
    ['23', 'Ordinary business income (loss)', v => v['8'] - v['22']],
  ],
  C: [
    ['1a', 'Gross receipts or sales', -1], ['1b', 'Returns and allowances', 1],
    ['1c', 'Balance', v => v['1a'] - v['1b']], ['2', 'Cost of goods sold (Form 1125-A)', 1],
    ['3', 'Gross profit', v => v['1c'] - v['2']], ['4', 'Dividends and inclusions (Schedule C)', -1],
    ['5', 'Interest', -1], ['6', 'Gross rents', -1], ['7', 'Gross royalties', -1],
    ['8', 'Capital gain net income (Schedule D)', -1], ['9', 'Net gain (loss) from Form 4797, Part II', -1],
    ['10', 'Other income', -1], ['11', 'Total income', v => sum(v, ['3', '4', '5', '6', '7', '8', '9', '10'])],
    ['12', 'Compensation of officers (Form 1125-E)', 1], ['13', 'Salaries and wages', 1], ['14', 'Repairs and maintenance', 1],
    ['15', 'Bad debts', 1], ['16', 'Rents', 1], ['17', 'Taxes and licenses', 1], ['18', 'Interest', 1],
    ['19', 'Charitable contributions', 1], ['20', 'Depreciation (Form 4562)', 1], ['21', 'Depletion', 1],
    ['22', 'Advertising', 1], ['23', 'Pension, profit-sharing, etc., plans', 1], ['24', 'Employee benefit programs', 1],
    ['25', 'Energy efficient commercial buildings deduction', 1], ['26', 'Other deductions (statement)', 1],
    ['27', 'Total deductions', v => sum(v, ['12', '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '24', '25', '26'])],
    ['28', 'Taxable income before NOL and special deductions', v => v['11'] - v['27']],
  ],
  E: [
    ['1', 'Gross receipts or sales', -1], ['2', 'Returns and allowances', 1], ['3', 'Subtract line 2 from line 1', v => v['1'] - v['2']],
    ['4', 'Cost of goods sold (Part III)', 1], ['5', 'Gross profit', v => v['3'] - v['4']], ['6', 'Other income', -1],
    ['7', 'Gross income', v => v['5'] + v['6']],
    ['8', 'Advertising', 1], ['9', 'Car and truck expenses', 1], ['10', 'Commissions and fees', 1], ['11', 'Contract labor', 1],
    ['12', 'Depletion', 1], ['13', 'Depreciation and section 179', 1], ['14', 'Employee benefit programs', 1],
    ['15', 'Insurance (other than health)', 1], ['16a', 'Interest — mortgage (paid to banks)', 1], ['16b', 'Interest — other', 1],
    ['17', 'Legal and professional services', 1], ['18', 'Office expense', 1], ['19', 'Pension and profit-sharing plans', 1],
    ['20a', 'Rent — vehicles, machinery, equipment', 1], ['20b', 'Rent — other business property', 1], ['21', 'Repairs and maintenance', 1],
    ['22', 'Supplies', 1], ['23', 'Taxes and licenses', 1], ['24a', 'Travel', 1], ['24b', 'Deductible meals', 1], ['25', 'Utilities', 1],
    ['26', 'Wages', 1], ['27a', 'Energy efficient commercial buildings deduction', 1], ['27b', 'Other expenses (Part V)', 1],
    ['28', 'Total expenses', v => sum(v, ['8', '9', '10', '11', '12', '13', '14', '15', '16a', '16b', '17', '18', '19', '20a', '20b', '21', '22', '23', '24a', '24b', '25', '26', '27a', '27b'])],
    ['31', 'Net profit (loss) (before line 30 home office)', v => v['7'] - v['28']],
  ],
};

/* Schedule K. [line, label, sign, kind]; kind inc/ded enter the income reconciliation total, memo does not. */
const SCHK = {
  S: [
    ['1', 'Ordinary business income (loss)', 0, 'inc'], ['2', 'Net rental real estate income (loss)', -1, 'inc'],
    ['4', 'Interest income', -1, 'inc'], ['5a', 'Ordinary dividends', -1, 'inc'], ['6', 'Royalties', -1, 'inc'],
    ['7', 'Net short-term capital gain (loss)', -1, 'inc'], ['8a', 'Net long-term capital gain (loss)', -1, 'inc'],
    ['9', 'Net section 1231 gain (loss)', -1, 'inc'], ['10', 'Other income (loss)', -1, 'inc'],
    ['11', 'Section 179 deduction', 1, 'ded'], ['12a', 'Charitable contributions', 1, 'ded'],
    ['16a', 'Tax-exempt interest income', -1, 'memo'], ['16b', 'Other tax-exempt income', -1, 'memo'],
    ['16c', 'Nondeductible expenses', 1, 'memo'], ['16d', 'Distributions', 1, 'memo'],
  ],
  P: [
    ['1', 'Ordinary business income (loss)', 0, 'inc'], ['2', 'Net rental real estate income (loss)', -1, 'inc'],
    ['4a', 'Guaranteed payments for services', 1, 'inc'],
    ['5', 'Interest income', -1, 'inc'], ['6a', 'Ordinary dividends', -1, 'inc'], ['7', 'Royalties', -1, 'inc'],
    ['8', 'Net short-term capital gain (loss)', -1, 'inc'], ['9a', 'Net long-term capital gain (loss)', -1, 'inc'],
    ['10', 'Net section 1231 gain (loss)', -1, 'inc'], ['11', 'Other income (loss)', -1, 'inc'],
    ['12', 'Section 179 deduction', 1, 'ded'], ['13a', 'Contributions', 1, 'ded'],
    ['18a', 'Tax-exempt interest income', -1, 'memo'], ['18b', 'Other tax-exempt income', -1, 'memo'],
    ['18c', 'Nondeductible expenses', 1, 'memo'], ['19a', 'Distributions of cash and marketable securities', 1, 'memo'],
  ],
};

/* Schedule L. [line, label, side]; 'T' = total line. */
const SCHL = {
  S: [['1', 'Cash', 'A'], ['2a', 'Trade notes and accounts receivable', 'A'], ['2b', 'Less allowance for bad debts', 'A'], ['3', 'Inventories', 'A'],
    ['4', 'U.S. government obligations', 'A'], ['5', 'Tax-exempt securities', 'A'], ['6', 'Other current assets', 'A'], ['7', 'Loans to shareholders', 'A'],
    ['8', 'Mortgage and real estate loans', 'A'], ['9', 'Other investments', 'A'], ['10a', 'Buildings and other depreciable assets', 'A'],
    ['10b', 'Less accumulated depreciation', 'A'], ['11a', 'Depletable assets', 'A'], ['11b', 'Less accumulated depletion', 'A'], ['12', 'Land', 'A'],
    ['13a', 'Intangible assets (amortizable only)', 'A'], ['13b', 'Less accumulated amortization', 'A'], ['14', 'Other assets', 'A'], ['15', 'Total assets', 'TA'],
    ['16', 'Accounts payable', 'L'], ['17', 'Mortgages, notes, bonds payable in less than 1 year', 'L'], ['18', 'Other current liabilities', 'L'],
    ['19', 'Loans from shareholders', 'L'], ['20', 'Mortgages, notes, bonds payable in 1 year or more', 'L'], ['21', 'Other liabilities', 'L'],
    ['22', 'Capital stock', 'L'], ['23', 'Additional paid-in capital', 'L'], ['24', 'Retained earnings', 'L'], ['25', "Adjustments to shareholders' equity", 'L'],
    ['26', 'Less cost of treasury stock', 'L'], ['27', "Total liabilities and shareholders' equity", 'TL']],
  P: [['1', 'Cash', 'A'], ['2a', 'Trade notes and accounts receivable', 'A'], ['2b', 'Less allowance for bad debts', 'A'], ['3', 'Inventories', 'A'],
    ['4', 'U.S. government obligations', 'A'], ['5', 'Tax-exempt securities', 'A'], ['6', 'Other current assets', 'A'], ['7a', 'Loans to partners (or persons related to partners)', 'A'],
    ['7b', 'Mortgage and real estate loans', 'A'], ['8', 'Other investments', 'A'], ['9a', 'Buildings and other depreciable assets', 'A'],
    ['9b', 'Less accumulated depreciation', 'A'], ['10a', 'Depletable assets', 'A'], ['10b', 'Less accumulated depletion', 'A'], ['11', 'Land', 'A'],
    ['12a', 'Intangible assets (amortizable only)', 'A'], ['12b', 'Less accumulated amortization', 'A'], ['13', 'Other assets', 'A'], ['14', 'Total assets', 'TA'],
    ['15', 'Accounts payable', 'L'], ['16', 'Mortgages, notes, bonds payable in less than 1 year', 'L'], ['17', 'Other current liabilities', 'L'],
    ['18', 'All nonrecourse loans', 'L'], ['19a', 'Loans from partners (or persons related to partners)', 'L'], ['19b', 'Mortgages, notes, bonds payable in 1 year or more', 'L'],
    ['20', 'Other liabilities', 'L'], ['21', "Partners' capital accounts", 'L'], ['22', 'Total liabilities and capital', 'TL']],
  C: [['1', 'Cash', 'A'], ['2a', 'Trade notes and accounts receivable', 'A'], ['2b', 'Less allowance for bad debts', 'A'], ['3', 'Inventories', 'A'],
    ['4', 'U.S. government obligations', 'A'], ['5', 'Tax-exempt securities', 'A'], ['6', 'Other current assets', 'A'], ['7', 'Loans to shareholders', 'A'],
    ['8', 'Mortgage and real estate loans', 'A'], ['9', 'Other investments', 'A'], ['10a', 'Buildings and other depreciable assets', 'A'],
    ['10b', 'Less accumulated depreciation', 'A'], ['11a', 'Depletable assets', 'A'], ['11b', 'Less accumulated depletion', 'A'], ['12', 'Land', 'A'],
    ['13a', 'Intangible assets (amortizable only)', 'A'], ['13b', 'Less accumulated amortization', 'A'], ['14', 'Other assets', 'A'], ['15', 'Total assets', 'TA'],
    ['16', 'Accounts payable', 'L'], ['17', 'Mortgages, notes, bonds payable in less than 1 year', 'L'], ['18', 'Other current liabilities', 'L'],
    ['19', 'Loans from shareholders', 'L'], ['20', 'Mortgages, notes, bonds payable in 1 year or more', 'L'], ['21', 'Other liabilities', 'L'],
    ['22', 'Capital stock', 'L'], ['23', 'Additional paid-in capital', 'L'], ['24', 'Retained earnings — appropriated', 'L'],
    ['25', 'Retained earnings — unappropriated', 'L'], ['26', "Adjustments to shareholders' equity", 'L'], ['27', 'Less cost of treasury stock', 'L'],
    ['28', "Total liabilities and shareholders' equity", 'TL']],
};

/* Balance-sheet semantic → Sch L line per form */
const BS = {
  a_cash: ['1', '1', '1'], a_ar: ['2a', '2a', '2a'], a_allow: ['2b', '2b', '2b'], a_inv: ['3', '3', '3'], a_govt: ['4', '4', '4'],
  a_texsec: ['5', '5', '5'], a_othcur: ['6', '6', '6'], a_loanown: ['7', '7a', '7'], a_mortln: ['8', '7b', '8'], a_invest: ['9', '8', '9'],
  a_dep: ['10a', '9a', '10a'], a_accdep: ['10b', '9b', '10b'], a_depl: ['11a', '10a', '11a'], a_accdepl: ['11b', '10b', '11b'], a_land: ['12', '11', '12'],
  a_intang: ['13a', '12a', '13a'], a_accam: ['13b', '12b', '13b'], a_oth: ['14', '13', '14'],
  l_ap: ['16', '15', '16'], l_stnotes: ['17', '16', '17'], l_othcur: ['18', '17', '18'], l_nonrec: ['20', '18', '20'], l_loanown: ['19', '19a', '19'],
  l_ltnotes: ['20', '19b', '20'], l_oth: ['21', '20', '21'],
  e_stock: ['22', '21', '22'], e_apic: ['23', '21', '23'], e_re: ['24', '21', '25'], e_adj: ['25', '21', '26'], e_treas: ['26', '21', '27'],
  eq_contrib: ['23', '21', '23'], eq_dist: ['24', '21', '25'],
};

/* Mapping codes: [id, label, class, group, S, P, C, E, nondeductiblePct]
 * class: A asset, L liability, Q equity, R revenue/income, X expense/COGS */
const CODE_ROWS = [
  // Income
  ['rev_sales', 'Gross receipts or sales', 'R', 'Income', '1a', '1a', '1a', '1'],
  ['rev_returns', 'Returns and allowances / discounts', 'R', 'Income', '1b', '1b', '1b', '2'],
  ['rev_other', 'Other income (ordinary)', 'R', 'Income', '5', '7', '10', '6'],
  ['rev_4797', 'Ordinary gain (loss) — Form 4797 Part II', 'R', 'Income', '4', '6', '9', 'X:Form 4797'],
  ['rev_1231', 'Section 1231 gain (loss) — Form 4797', 'R', 'Income', 'K:9', 'K:10', '9', 'X:Form 4797'],
  ['rev_interest', 'Interest income', 'R', 'Income', 'K:4', 'K:5', '5', 'X:Sch B'],
  ['rev_div', 'Dividend income', 'R', 'Income', 'K:5a', 'K:6a', '4', 'X:Sch B'],
  ['rev_royalty', 'Royalty income', 'R', 'Income', 'K:6', 'K:7', '7', 'X:Sch E'],
  ['rev_rent', 'Rental real estate income (Form 8825)', 'R', 'Income', 'K:2', 'K:2', '6', 'X:Sch E'],
  ['rev_stcg', 'Short-term capital gain (loss)', 'R', 'Income', 'K:7', 'K:8', '8', 'X:Sch D'],
  ['rev_ltcg', 'Long-term capital gain (loss)', 'R', 'Income', 'K:8a', 'K:9a', '8', 'X:Sch D'],
  ['rev_teint', 'Tax-exempt interest income', 'R', 'Income', 'K:16a', 'K:18a', 'TE', 'TE'],
  ['rev_teoth', 'Other tax-exempt income', 'R', 'Income', 'K:16b', 'K:18b', 'TE', 'TE'],
  // COGS
  ['cogs_purch', 'COGS — purchases / materials', 'X', 'Cost of goods sold', '2', '2', '2', '4'],
  ['cogs_labor', 'COGS — cost of labor', 'X', 'Cost of goods sold', '2', '2', '2', '4'],
  ['cogs_other', 'COGS — other costs', 'X', 'Cost of goods sold', '2', '2', '2', '4'],
  // Deductions
  ['exp_officer', 'Compensation of officers', 'X', 'Deductions', '7', 'NA', '12', 'NA'],
  ['exp_gp', 'Guaranteed payments to partners', 'X', 'Deductions', 'NA', '10', 'NA', 'NA'],
  ['exp_wages', 'Salaries and wages', 'X', 'Deductions', '8', '9', '13', '26'],
  ['exp_repairs', 'Repairs and maintenance', 'X', 'Deductions', '9', '11', '14', '21'],
  ['exp_baddebt', 'Bad debts', 'X', 'Deductions', '10', '12', '15', '27b'],
  ['exp_rent', 'Rent — real property', 'X', 'Deductions', '11', '13', '16', '20b'],
  ['exp_rentequip', 'Rent — vehicles, machinery, equipment', 'X', 'Deductions', '11', '13', '16', '20a'],
  ['exp_taxes', 'Taxes and licenses (incl. payroll taxes)', 'X', 'Deductions', '12', '14', '17', '23'],
  ['exp_interest', 'Interest expense', 'X', 'Deductions', '13', '15', '18', '16b'],
  ['exp_mortint', 'Mortgage interest (paid to banks)', 'X', 'Deductions', '13', '15', '18', '16a'],
  ['exp_depr', 'Depreciation', 'X', 'Deductions', '14', '16a', '20', '13'],
  ['exp_179', 'Section 179 expense', 'X', 'Deductions', 'K:11', 'K:12', '20', '13'],
  ['exp_amort', 'Amortization', 'X', 'Deductions', '20', '21', '26', '27b'],
  ['exp_depletion', 'Depletion', 'X', 'Deductions', '15', '17', '21', '12'],
  ['exp_advert', 'Advertising and marketing', 'X', 'Deductions', '16', '21', '22', '8'],
  ['exp_pension', 'Pension / retirement plan contributions', 'X', 'Deductions', '17', '18', '23', '19'],
  ['exp_benefits', 'Employee benefit programs (health, etc.)', 'X', 'Deductions', '18', '19', '24', '14'],
  ['exp_insur', 'Insurance (other than health)', 'X', 'Deductions', '20', '21', '26', '15'],
  ['exp_legal', 'Legal and professional fees', 'X', 'Deductions', '20', '21', '26', '17'],
  ['exp_office', 'Office expense', 'X', 'Deductions', '20', '21', '26', '18'],
  ['exp_supplies', 'Supplies', 'X', 'Deductions', '20', '21', '26', '22'],
  ['exp_travel', 'Travel', 'X', 'Deductions', '20', '21', '26', '24a'],
  ['exp_meals50', 'Meals — 50% deductible', 'X', 'Deductions', '20', '21', '26', '24b', 0.5],
  ['exp_meals100', 'Meals — 100% deductible (company events, etc.)', 'X', 'Deductions', '20', '21', '26', '27b'],
  ['exp_utilities', 'Utilities and telephone', 'X', 'Deductions', '20', '21', '26', '25'],
  ['exp_auto', 'Car and truck expenses', 'X', 'Deductions', '20', '21', '26', '9'],
  ['exp_commiss', 'Commissions and fees', 'X', 'Deductions', '20', '21', '26', '10'],
  ['exp_contract', 'Contract labor', 'X', 'Deductions', '20', '21', '26', '11'],
  ['exp_bank', 'Bank and merchant fees', 'X', 'Deductions', '20', '21', '26', '27b'],
  ['exp_other', 'Other deductions', 'X', 'Deductions', '20', '21', '26', '27b'],
  ['exp_charity', 'Charitable contributions', 'X', 'Deductions', 'K:12a', 'K:13a', '19', 'X:Sch A'],
  ['exp_rental', 'Rental real estate expenses (Form 8825)', 'X', 'Deductions', 'K:2', 'K:2', '26', 'X:Sch E'],
  // Nondeductible
  ['exp_entertain', 'Entertainment (nondeductible)', 'X', 'Nondeductible', 'ND', 'ND', 'ND', 'ND', 1],
  ['exp_penalty', 'Fines and penalties (nondeductible)', 'X', 'Nondeductible', 'ND', 'ND', 'ND', 'ND', 1],
  ['exp_offlife', 'Officer life insurance (nondeductible)', 'X', 'Nondeductible', 'ND', 'ND', 'ND', 'ND', 1],
  ['exp_political', 'Political contributions / lobbying', 'X', 'Nondeductible', 'ND', 'ND', 'ND', 'ND', 1],
  ['exp_fedtax', 'Federal income tax expense', 'X', 'Nondeductible', 'ND', 'ND', 'ND', 'ND', 1],
  // Assets
  ['a_cash', 'Cash', 'A', 'Assets'], ['a_ar', 'Accounts receivable', 'A', 'Assets'], ['a_allow', 'Allowance for bad debts', 'A', 'Assets'],
  ['a_inv', 'Inventories', 'A', 'Assets'], ['a_govt', 'U.S. government obligations', 'A', 'Assets'], ['a_texsec', 'Tax-exempt securities', 'A', 'Assets'],
  ['a_othcur', 'Other current assets', 'A', 'Assets'], ['a_loanown', 'Loans to shareholders / partners', 'A', 'Assets'],
  ['a_mortln', 'Mortgage and real estate loans', 'A', 'Assets'], ['a_invest', 'Other investments', 'A', 'Assets'],
  ['a_dep', 'Buildings and depreciable assets', 'A', 'Assets'], ['a_accdep', 'Accumulated depreciation', 'A', 'Assets'],
  ['a_depl', 'Depletable assets', 'A', 'Assets'], ['a_accdepl', 'Accumulated depletion', 'A', 'Assets'], ['a_land', 'Land', 'A', 'Assets'],
  ['a_intang', 'Intangible assets', 'A', 'Assets'], ['a_accam', 'Accumulated amortization', 'A', 'Assets'], ['a_oth', 'Other assets', 'A', 'Assets'],
  // Liabilities
  ['l_ap', 'Accounts payable', 'L', 'Liabilities'], ['l_stnotes', 'Notes payable — less than 1 year', 'L', 'Liabilities'],
  ['l_othcur', 'Other current liabilities (credit cards, payroll, sales tax)', 'L', 'Liabilities'], ['l_nonrec', 'Nonrecourse loans', 'L', 'Liabilities'],
  ['l_loanown', 'Loans from shareholders / partners', 'L', 'Liabilities'], ['l_ltnotes', 'Notes payable — 1 year or more', 'L', 'Liabilities'],
  ['l_oth', 'Other liabilities', 'L', 'Liabilities'],
  // Equity
  ['e_stock', 'Capital stock', 'Q', 'Equity'], ['e_apic', 'Additional paid-in capital', 'Q', 'Equity'],
  ['e_re', "Retained earnings / partners' or owner's capital", 'Q', 'Equity'], ['e_adj', "Adjustments to equity (AOCI)", 'Q', 'Equity'],
  ['e_treas', 'Treasury stock', 'Q', 'Equity'], ['eq_contrib', 'Capital contributions', 'Q', 'Equity'],
  ['eq_dist', 'Distributions / draws / dividends paid', 'Q', 'Equity'],
];

const CODES = {};
CODE_ROWS.forEach(r => {
  const [id, t, cls, g, s, p, c, e, nd] = r;
  const c0 = { id, t, cls, g, nd: nd || 0, dest: {} };
  if (BS[id]) {
    const [ls, lp, lc] = BS[id];
    c0.dest = { S: ['L:' + ls], P: ['L:' + lp], C: ['L:' + lc], E: ['BS'] };
    if (id === 'eq_dist') { c0.dest.S.push('K:16d'); c0.dest.P.push('K:19a'); }
  } else {
    c0.dest = { S: [s], P: [p], C: [c], E: [e] };
  }
  CODES[id] = c0;
});
const CODE_GROUPS = ['Income', 'Cost of goods sold', 'Deductions', 'Nondeductible', 'Assets', 'Liabilities', 'Equity'];

/* Where a code lands on a given form, for display */
function destLabel(code, f) {
  const c = CODES[code]; if (!c) return '';
  return c.dest[f].map(d => {
    if (d === 'NA') return 'n/a for ' + FORMS[f].short;
    if (d === 'BS') return 'Balance sheet (book only)';
    if (d === 'ND') return f === 'C' ? 'Nondeductible — M-1' : f === 'E' ? 'Nondeductible' : 'Sch K ' + FORMS[f].ndLine.slice(2);
    if (d === 'TE') return 'Tax-exempt — M-1';
    if (d.startsWith('X:')) return d.slice(2) + ' (outside this form)';
    if (d.startsWith('K:')) return 'Sch K ' + d.slice(2);
    if (d.startsWith('L:')) return 'Sch L ' + d.slice(2);
    return (f === 'E' ? 'Sch C ' : 'p1 ') + d;
  }).join(' + ') + (c.nd && c.nd < 1 ? ` (${Math.round((1 - c.nd) * 100)}%; rest nondeductible)` : '');
}

/* Auto-mapping rules, evaluated in order against the lowercased account name. */
const RULES = [
  [/accum[a-z.]*\s*(depr|dep\b)|a\/d\b|accumulated depreciation/, 'a_accdep'],
  [/accum[a-z.]*\s*amort/, 'a_accam'],
  [/allowance.*(doubtful|bad)|bad debt.*(reserve|allowance)/, 'a_allow'],
  [/intercompany|due to\/from|due from\/to/, 'a_oth'],
  [/employee advance|clearing|in transit|unbilled/, 'a_othcur'],
  [/opening bal(ance)? equity/, 'e_re'],
  [/undeposited|petty cash|checking|savings|money market|cash\b|bank\b(?!.*(fee|charge|loan))/, 'a_cash'],
  [/accounts? receivable|\ba\/r\b|trade receivable/, 'a_ar'],
  [/(loan|due|advance)s? (to|from) (shareholder|officer|partner|member|owner)|(shareholder|officer|partner|member) (receivable|loan|payable)|(shareholder|officer|partner|member)s? loan/, 'OWNERLOAN'],
  [/\bloans? to\b|due from|notes? receivable|\bn\/r\b|loans? receivable/, 'a_oth'],
  [/inventory/, 'a_inv'],
  [/car (&|and) truck|auto expense|vehicle expense|truck expense/, 'exp_auto'],
  [/prepaid|deposits? paid|employee advance|other current asset|uncategorized asset/, 'a_othcur'],
  [/goodwill|intangible|organization cost|start.?up cost|customer list|franchise/, 'a_intang'],
  [/\bland\b(?!scap)/, 'a_land'],
  [/vehicle|truck|\bvans?\b|trailer|equipment|furniture|fixture|machinery|computer|building|leasehold|improvement|fixed asset|property and/, 'a_dep'],
  [/customer deposits?|deposits? (received|held)|unearned|deferred revenue|retainers? held/, 'l_othcur'],
  [/security deposit|deposits\b|investment|other asset/, 'a_oth'],
  [/accounts? payable|\ba\/p\b/, 'l_ap'],
  [/credit card|amex|american express|visa|mastercard|discover|chase card|capital one|payroll liabilit|payroll tax payable|accrued|sales tax payable|sales tax agency|withholding|deferred revenue|unearned|customer deposit|line of credit|current portion/, 'l_othcur'],
  [/sba|eidl|ppp loan|mortgage payable|note[s]? payable|\bn\/p\b|loan payable|long.?term|bank loan|vehicle loan|truck loan|equipment loan|\bloans?\b/, 'l_ltnotes'],
  [/payable|deductions?\b|garnish|child support|withh|outstanding check|accrued/, 'l_othcur'],
  [/distribution|draws?\b|owner'?s? pay|personal expense|dividends? paid/, 'eq_dist'],
  [/owner'?s? (investment|contribution)|capital contribution|contributed capital|member contribution|partner contribution/, 'eq_contrib'],
  [/additional paid|paid.?in capital|\bapic\b/, 'e_apic'],
  [/common stock|capital stock|preferred stock/, 'e_stock'],
  [/treasury stock/, 'e_treas'],
  [/retained earnings|opening bal(ance)? equity|partners?'? capital|members?'? (equity|capital)|owner'?s? equity|capital account/, 'e_re'],
  [/^recruit/, 'exp_other'],
  [/\bcfo\b|consult|management (fees?|services)|professional services/, 'exp_legal'],
  [/payroll (processing|service)|processing fee/, 'exp_other'],
  [/return|refund|discounts? (given|allowed)|sales discounts?|allowance/, 'rev_returns'],
  [/tax.?exempt|muni(cipal)? interest/, 'rev_teint'],
  [/ppp|erc\b|employee retention credit|forgiv/, 'rev_teoth'],
  [/interest (income|earned)|interest inc/, 'rev_interest'],
  [/dividend (income|earned)|dividends received/, 'rev_div'],
  [/royalt/, 'rev_royalty'],
  [/gain|loss on (sale|disposal)/, 'rev_1231'],
  [/rental income|rent income/, 'rev_rent'],
  [/other income|misc(ellaneous)? income|finance charge income|late fee income|uncategorized income|refunds received/, 'rev_other'],
  [/sales|revenue|income|services|fees earned|consulting|contract income|billable/, 'rev_sales'],
  [/cost of (goods|sales)|cogs|materials|purchases|job (cost|supplies|materials)|subcontract.*cogs|freight in|merchant account fees.*cogs/, 'cogs_purch'],
  [/direct labor|cost of labor|production labor/, 'cogs_labor'],
  [/officer.*(comp|salar|wage)|(comp|salar|wage).*officer|shareholder wages/, 'exp_officer'],
  [/guaranteed payment/, 'exp_gp'],
  [/payroll tax|fica|futa|suta|employer tax|taxes|licenses|permit|property tax/, 'exp_taxes'],
  [/officer.*life|life insurance/, 'exp_offlife'],
  [/health|medical|dental|vision|hsa\b|employee benefit/, 'exp_benefits'],
  [/401|simple ira|sep\b|pension|retirement|profit.?sharing/, 'exp_pension'],
  [/salar|wage|payroll|gross pay/, 'exp_wages'],
  [/contract labor|contractor|subcontract|1099/, 'exp_contract'],
  [/commission/, 'exp_commiss'],
  [/repair|maintenance/, 'exp_repairs'],
  [/bad debt/, 'exp_baddebt'],
  [/rent.*(equip|vehicle|machin)|equipment rent|equipment lease/, 'exp_rentequip'],
  [/rent|lease/, 'exp_rent'],
  [/mortgage interest/, 'exp_mortint'],
  [/interest/, 'exp_interest'],
  [/section 179|sec\.? 179/, 'exp_179'],
  [/amortiz/, 'exp_amort'],
  [/depreciation/, 'exp_depr'],
  [/depletion/, 'exp_depletion'],
  [/advertis|marketing|promotion|website|seo\b/, 'exp_advert'],
  [/penalt|fines?\b|settlement/, 'exp_penalty'],
  [/political|lobby/, 'exp_political'],
  [/federal income tax/, 'exp_fedtax'],
  [/meal|dining|food/, 'exp_meals50'],
  [/entertainment/, 'exp_entertain'],
  [/charit|donation|contribution/, 'exp_charity'],
  [/insurance|workers?.?comp/, 'exp_insur'],
  [/legal|accounting|professional|bookkeep|cpa\b|attorney/, 'exp_legal'],
  [/travel|airfare|lodging|hotel/, 'exp_travel'],
  [/car\b|truck|auto|vehicle|fuel|gas\b|gasoline|mileage|parking|tolls/, 'exp_auto'],
  [/utilit|electric|water|phone|telephone|internet|cell/, 'exp_utilities'],
  [/bank (charge|fee|service)|merchant|credit card fee|processing fee|service charge/, 'exp_bank'],
  [/office|postage|software|subscription|printing/, 'exp_office'],
  [/suppl|small tool/, 'exp_supplies'],
  [/expense|dues|training|education|uniform|janitorial|security|misc|uncategorized|ask my accountant|reconciliation discrepanc/, 'exp_other'],
];

/* ---------- Mapping choices = lines on the return ----------
 * The dropdown offers only lines that actually appear on the selected return (page 1, Form 1125-A,
 * Schedule K, Schedule L, M-1/M-2 items). Each choice stands for one canonical internal code. Accounts that
 * were auto-mapped to a more detailed code (e.g. insurance) keep it, so switching a client to Schedule C
 * (where insurance has its own line) loses nothing; they simply show under the line they land on. */
const OWN_OPTION = ['eq_contrib', 'eq_dist', 'exp_fedtax', 'exp_gp'];
const CANON_PREF = ['exp_other', 'rev_other', 'rev_sales', 'a_othcur', 'l_othcur', 'a_oth', 'l_oth', 'e_re', 'a_cash', 'exp_taxes', 'exp_rent', 'exp_interest', 'exp_depr', 'rev_ltcg', 'rev_rent', 'rev_teint', 'exp_penalty', 'l_ltnotes'];
function optKey(id, f) {
  const c = CODES[id]; if (!c) return null; const d = c.dest[f]; if (!d || d[0] === 'NA') return null;
  if (OWN_OPTION.includes(id)) return 'own:' + id;
  if (f === 'E' && d[0] === 'BS') return 'BS:' + c.cls;
  if (id.startsWith('cogs_')) return d.join('|') + '|' + id;
  return d.join('|') + (c.nd && c.nd < 1 ? '|nd' + c.nd : '');
}
const COGS_LINE = { S: { cogs_purch: 'Form 1125-A line 2, purchases', cogs_labor: 'Form 1125-A line 3, cost of labor', cogs_other: 'Form 1125-A line 5, other costs' },
  E: { cogs_purch: 'Part III line 36, purchases', cogs_labor: 'Part III line 37, cost of labor', cogs_other: 'Part III line 39, other costs' } };
function lineText(f, d) {
  const find = (T, l) => (T[f] || []).find(r => r[0] === l);
  if (d.startsWith('K:')) { const r = find(SCHK, d.slice(2)); return { label: `Sch K ${d.slice(2)} · ${r ? r[1] : ''}`, grp: 'Schedule K items', idx: (SCHK[f] || []).indexOf(r) }; }
  if (d.startsWith('L:')) { const r = find(SCHL, d.slice(2)); const i = (SCHL[f] || []).indexOf(r); const side = r && r[2] === 'A' ? 'Schedule L — assets' : 'Schedule L — liabilities & equity'; return { label: `Sch L ${d.slice(2)} · ${r ? r[1] : ''}`, grp: side, idx: i }; }
  if (d === 'ND') return { label: f === 'E' ? 'Not deductible (penalties, entertainment…)' : 'Nondeductible expense · M-1 add-back', grp: 'M-1 / not deductible', idx: 0 };
  if (d === 'TE') return { label: f === 'E' ? 'Tax-exempt income (not reported)' : 'Tax-exempt income · M-1', grp: 'M-1 / not deductible', idx: 1 };
  if (d.startsWith('X:')) return { label: `Not on ${FORMS[f].short} · goes to ${d.slice(2)}`, grp: 'Reported elsewhere', idx: 0 };
  const r = find(PAGE1, d); const i = PAGE1[f].indexOf(r);
  const pre = f === 'E' ? 'Line' : 'Line';
  return { label: `${pre} ${d} · ${r ? r[1] : ''}`, grp: r && r[2] === -1 ? (f === 'E' ? 'Schedule C — income' : 'Page 1 — income') : (f === 'E' ? 'Schedule C — expenses' : 'Page 1 — deductions'), idx: i };
}
const _lineOptCache = {};
function lineOptions(f) {
  if (_lineOptCache[f]) return _lineOptCache[f];
  const groups = {};
  Object.keys(CODES).forEach(id => { const k = optKey(id, f); if (k) (groups[k] = groups[k] || []).push(id); });
  const L10 = { S: '20', P: '21', C: '26', E: '27b' }[f];
  const opts = Object.entries(groups).map(([key, ids]) => {
    const code = CANON_PREF.find(p => ids.includes(p)) || ids[0]; const c = CODES[code]; const d = c.dest[f];
    let t;
    if (key.startsWith('own:')) {
      const lbl = { eq_contrib: { S: 'Capital contributions · Sch L 23', P: "Capital contributed · M-2 line 2 (Sch L 21)", C: 'Capital contributions · Sch L 23', E: "Owner's contributions (not on Sch C)" },
        eq_dist: { S: 'Distributions · Sch K 16d (reduces Sch L 24)', P: 'Distributions · Sch K 19a, M-2 line 6', C: 'Dividends / distributions · M-2 line 5', E: 'Owner draws (not deductible)' },
        exp_fedtax: { S: 'Federal income tax · M-1 add-back', P: 'Federal income tax · M-1 add-back', C: 'Federal income tax per books · M-1 line 2', E: 'Federal income tax (not deductible)' },
        exp_gp: { P: 'Line 10 · Guaranteed payments to partners (Sch K 4a)' } }[code][f];
      const grp = code === 'exp_gp' ? 'Page 1 — deductions' : code === 'exp_fedtax' ? 'M-1 / not deductible' : f === 'E' ? 'Balance sheet (not on Schedule C)' : 'Schedule L — liabilities & equity';
      t = { label: lbl, grp, idx: code === 'exp_gp' ? PAGE1.P.findIndex(r => r[0] === '10') : 99 };
    } else if (key.startsWith('BS:')) {
      t = { label: { A: 'Asset', L: 'Liability', Q: "Owner's equity" }[c.cls] + ' (book balance sheet only)', grp: 'Balance sheet (not on Schedule C)', idx: { A: 0, L: 1, Q: 2 }[c.cls] };
    } else {
      t = lineText(f, d[0]);
      if (d.length > 1) t.label += ' + ' + d.slice(1).map(x => lineText(f, x).label.split(' · ')[0]).join(', ');
      if (code.startsWith('cogs_')) t.label = (f === 'E' ? 'Line 4 · Cost of goods sold — ' : 'Line 2 · Cost of goods sold — ') + ((COGS_LINE[f] || COGS_LINE.S)[code]);
      if (c.nd && c.nd < 1 && f === 'E') t.label = 'Line 24b · Meals (enter 100%; 50% deducted)';
      else if (c.nd && c.nd < 1) t.label = t.label.replace(' (statement)', '').replace(' (Part V)', '') + ` — meals, ${Math.round(c.nd * 100)}% not deductible`;
      if (c.cls === 'R' && /deductions|expenses/.test(t.grp)) t.grp = f === 'E' ? 'Schedule C — income' : 'Page 1 — income';
    }
    return { key, code, label: t.label, grp: t.grp, idx: t.idx + (c.nd ? 0.5 : 0) + (code.startsWith('cogs_') ? ids.length * 0 : 0) };
  });
  const GORDER = ['Page 1 — income', 'Schedule C — income', 'Cost of goods sold', 'Page 1 — deductions', 'Schedule C — expenses', 'Schedule K items', 'M-1 / not deductible', 'Reported elsewhere', 'Schedule L — assets', 'Schedule L — liabilities & equity', 'Balance sheet (not on Schedule C)'];
  opts.forEach(o => { if (o.code.startsWith('cogs_')) { o.grp = 'Cost of goods sold'; o.idx = ['cogs_purch', 'cogs_labor', 'cogs_other'].indexOf(o.code); } });
  opts.sort((a, b) => GORDER.indexOf(a.grp) - GORDER.indexOf(b.grp) || a.idx - b.idx || a.label.localeCompare(b.label));
  return (_lineOptCache[f] = opts);
}
/* The dropdown value that represents a (possibly more detailed) code on this return */
function canonCode(id, f) { const k = optKey(id, f); const o = k && lineOptions(f).find(x => x.key === k); return o ? o.code : ''; }
const sameLine = (a, b, f) => !!a && !!b && optKey(a, f) === optKey(b, f);
