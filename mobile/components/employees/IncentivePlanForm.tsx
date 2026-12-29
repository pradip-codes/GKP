import React, { useEffect, useMemo, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import apiClient from '../../services/api';
import { MonthCalendar, showDay, today } from '../attendance/attendanceKit';
import { Icon } from '../Icon';
import { SearchBar } from '../PagedList';
import { apiError, Field, KitButton, ListState, Pills, Sheet } from '../ScreenKit';
import { DESIGNATIONS, designationLabel, formatMonth, isDirectRate, isWholeMonths, lastDay, MAX_DESCRIPTION, MAX_PRODUCTS, OPTIONS_URL, PLANS_URL } from './incentivePlan';

interface FormRate { category: string; incentive_rate: string }
interface FormSlab { max_target: string; incentive: string }
interface Item {
  key: number; bank_id: string; target_type: 'FIXED' | 'SALARY_BASED'; fixed_target: string; salary_divisor: string;
  card_categories: FormRate[]; priority_category: string; target_slabs: FormSlab[];
}
interface Bank { id: string; name: string; category_sets: { category: string; incentive_rate: number }[][] }
interface Person { id: string; ids: string[]; name: string; code?: string; designation: string; former?: boolean }
type ListName = 'products' | 'cross_sales';

let nextKey = 1;
const newItem = (): Item => ({ key: nextKey++, bank_id: '', target_type: 'FIXED', fixed_target: '', salary_divisor: '1000', card_categories: [], priority_category: '', target_slabs: [] });
const textRates = (rates: { category: string; incentive_rate: any }[]) => rates.map((c) => ({ category: c.category, incentive_rate: String(c.incentive_rate) }));
const fromSaved = (item: any): Item => ({
  ...newItem(), bank_id: item.bank_id, card_categories: textRates(item.card_categories), priority_category: item.priority_category || '',
  target_type: item.target_type || 'FIXED', fixed_target: item.target_type === 'FIXED' ? String(item.fixed_target) : '', salary_divisor: String(item.salary_divisor || 1000),
  target_slabs: (item.target_slabs || []).map((s: any) => ({ max_target: s.max_target === null ? '' : String(s.max_target), incentive: String(s.incentive) })),
});
const slabStart = (slabs: FormSlab[], index: number) => (index === 0 ? 0 : Number(slabs[index - 1].max_target) || 0);
const isAmount = (v: string) => v.trim() !== '' && Number(v) >= 0;

/** What still has to be filled in for one product, or ''. */
const itemProblem = (item: Item, name: string, main: boolean) => {
  if (!item.bank_id) return `${name}: please choose a bank.`;
  if (main && item.target_type === 'FIXED' && !/^[1-9]\d*$/.test(item.fixed_target.trim())) return `${name}: please enter the target cards per month.`;
  if (main && item.target_type === 'SALARY_BASED' && !(Number(item.salary_divisor) >= 1)) return `${name}: please enter the number the salary is divided by.`;
  if (item.card_categories.some((c) => !isAmount(c.incentive_rate))) return `${name}: please enter every incentive rate.`;
  if (item.target_slabs.some((s, i) => !isAmount(s.incentive) || (i < item.target_slabs.length - 1 && !s.max_target.trim()) || (!!s.max_target.trim() && !(Number(s.max_target) > slabStart(item.target_slabs, i))))) return `${name}: please check the slabs.`;
  return '';
};

/** Adds an incentive plan, or edits `plan`: who it is for, up to 3 main products and any number of cross-sale products. */
export function IncentivePlanForm({ plan, onClose, onSaved }: { plan: any; onClose: () => void; onSaved: (text: string) => void }) {
  const { colors } = useTheme();
  const [options, setOptions] = useState<{ banks: Bank[]; employees: Person[]; go_live_month?: string } | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);
  const [dateOpen, setDateOpen] = useState<'from' | 'to' | null>(null);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(() => (plan ? {
    designation: plan.designation as string, all: plan.applies_to === 'ALL', employee_ids: plan.employees.map((e: any) => e.id) as string[],
    from: plan.effective_from as string, to: plan.effective_to as string, products: plan.products.map(fromSaved) as Item[], cross_sales: plan.cross_sales.map(fromSaved) as Item[], description: (plan.description || '') as string,
  } : { designation: 'TC', all: false, employee_ids: [] as string[], from: `${today().slice(0, 7)}-01`, to: lastDay(today().slice(0, 7)), products: [newItem()], cross_sales: [] as Item[], description: '' }));

  useEffect(() => {
    let active = true;
    apiClient.get(OPTIONS_URL).then((res) => {
      if (!active) return;
      const loaded = res.data.data;
      setOptions(loaded);
      setForm((f) => ({
        ...f,
        ...(!plan && loaded.go_live_month > f.from.slice(0, 7) ? { from: `${loaded.go_live_month}-01`, to: lastDay(loaded.go_live_month) } : {}),
        // The list has one entry per person; a plan can name another employee row of the same person
        employee_ids: [...new Set(f.employee_ids.map((id) => loaded.employees.find((e: Person) => e.ids.includes(id))?.id || id))],
      }));
    }).catch((e) => { if (active) setError(apiError(e, 'The banks and employees could not be loaded.')); });
    return () => { active = false; };
  }, [plan]);

  const banks = options?.banks || [];
  const staff = useMemo<Person[]>(() => {
    const current = (options?.employees || []).filter((e) => e.designation === form.designation);
    // Promoted or left since the plan was saved: still shown, so they can be taken out
    const former = !plan || plan.designation !== form.designation || !options ? [] : plan.employees
      .filter((e: any) => !current.some((s) => s.ids.includes(e.id)))
      .map((e: any) => ({ ...e, id: options.employees.find((o) => o.ids.includes(e.id))?.id || e.id, former: true }));
    return [...current, ...former];
  }, [options, plan, form.designation]);
  const shownStaff = staff.filter((s) => `${s.name} ${s.code || ''}`.toLowerCase().includes(search.trim().toLowerCase()));

  const change = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const changeItem = (list: ListName, key: number, patch: Partial<Item>) => setForm((f) => ({ ...f, [list]: f[list].map((item) => (item.key === key ? { ...item, ...patch } : item)) }));
  const removeItem = (list: ListName, key: number) => setForm((f) => ({ ...f, [list]: f[list].filter((item) => item.key !== key) }));
  const moveUp = (index: number) => setForm((f) => {
    const products = [...f.products];
    [products[index - 1], products[index]] = [products[index], products[index - 1]];
    return { ...f, products };
  });
  const changeDesignation = (designation: string) => {
    setSearch('');
    setForm((f) => (f.designation === designation ? f : { ...f, designation, employee_ids: [], products: f.products.map((p) => (designation === 'TC' ? p : { ...p, target_type: 'FIXED' })) }));
  };
  const used = [...form.products, ...form.cross_sales].map((i) => i.bank_id).filter(Boolean);
  const firstBank = banks.find((b) => b.id === form.products[0]?.bank_id)?.name;

  const save = async () => {
    const problem = (!form.all && !form.employee_ids.length && 'Please choose at least one employee.')
      || (form.to < form.from && 'The last day cannot be before the first day.')
      || form.products.map((p, i) => itemProblem(p, `Product ${i + 1}`, true)).find(Boolean)
      || form.cross_sales.map((p, i) => itemProblem(p, `Cross-sale ${i + 1}`, false)).find(Boolean);
    if (problem) return setError(problem);
    setSaving(true);
    setError('');
    try {
      const res = await apiClient.post(PLANS_URL, {
        id: plan?.id || null, designation: form.designation, applies_to: form.all ? 'ALL' : 'SELECTED', employee_ids: form.all ? [] : form.employee_ids,
        effective_from: form.from, effective_to: form.to, description: form.description.trim(),
        products: form.products.map((p) => ({
          bank_id: p.bank_id, target_type: p.target_type, fixed_target: p.fixed_target, salary_divisor: p.salary_divisor,
          card_categories: p.card_categories, priority_category: p.priority_category,
          target_slabs: p.target_slabs.map((s, i) => ({ min_target: slabStart(p.target_slabs, i), max_target: s.max_target.trim() === '' ? null : Number(s.max_target), incentive: s.incentive })),
        })),
        cross_sales: form.cross_sales.map((c) => ({ bank_id: c.bank_id, card_categories: c.card_categories })),
      });
      onSaved(res.data?.message || 'Incentive plan saved');
    } catch (e) {
      setError(apiError(e, 'The incentive plan could not be saved.'));
      setSaving(false);
    }
  };

  const hint = { fontSize: 12.5, lineHeight: 18, color: colors.textMid, marginBottom: 10 } as const;
  const heading = { fontSize: 15.5, fontWeight: '800', color: colors.text, marginTop: 6, marginBottom: 4 } as const;
  const label = { fontSize: 12, fontWeight: '700', color: colors.textMid, marginBottom: 5 } as const;
  const card = { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 14, marginBottom: 12 } as const;
  const check = (on: boolean) => (
    <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.primary, backgroundColor: on ? colors.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>{on && <Icon name="check" size={14} color="#fff" />}</View>
  );
  const checkRow = (key: string, on: boolean, text: string, sub: string, onPress: () => void) => (
    <TouchableOpacity key={key} onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={text} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
      {check(on)}
      <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: colors.text }}>{text}{!!sub && <Text style={{ fontWeight: '400', color: colors.textMid }}>  {sub}</Text>}</Text>
    </TouchableOpacity>
  );
  const iconButton = (icon: string, name: string, onPress: () => void, color = colors.textMid) => (
    <TouchableOpacity onPress={onPress} accessibilityRole="button" accessibilityLabel={name} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={18} color={color} /></TouchableOpacity>
  );
  const dateBox = (key: 'from' | 'to', text: string) => (
    <TouchableOpacity onPress={() => setDateOpen(dateOpen === key ? null : key)} accessibilityRole="button" accessibilityState={{ expanded: dateOpen === key }} style={{ flex: 1, padding: 12, borderRadius: 12, borderWidth: 1.5, borderColor: dateOpen === key ? colors.primary : colors.border, backgroundColor: colors.card }}>
      <Text style={{ fontSize: 12, color: colors.textMid }}>{text}</Text>
      <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text, marginTop: 2 }}>{showDay(form[key])}</Text>
    </TouchableOpacity>
  );

  const bankAndRates = (list: ListName, item: Item, target?: React.ReactNode) => {
    const bank = banks.find((b) => b.id === item.bank_id);
    const sets = bank?.category_sets || [];
    const pick = (set: { category: string; incentive_rate: number }[] = []) => ({ card_categories: textRates(set), priority_category: set[0]?.category || '' });
    const direct = isDirectRate(item.card_categories);
    const main = list === 'products';
    return (
      <>
        <Pills
          label="Bank"
          options={banks.filter((b) => b.id === item.bank_id || !used.includes(b.id)).map((b) => ({ value: b.id, label: b.name }))}
          selected={item.bank_id}
          onPress={(id) => { if (id !== item.bank_id) changeItem(list, item.key, { bank_id: id, target_slabs: [], ...pick(banks.find((b) => b.id === id)?.category_sets[0]) }); }}
        />
        {target}
        {sets.length > 1 && (
          <Pills
            label="Rates"
            options={sets.map((s, i) => ({ value: String(i), label: isDirectRate(s) ? 'One rate per card' : s.map((c) => c.category).join(' / ') }))}
            selected={String(sets.findIndex((s) => s.length === item.card_categories.length))}
            onPress={(i) => changeItem(list, item.key, pick(sets[Number(i)]))}
          />
        )}
        {item.card_categories.map((c, index) => (
          <Field key={c.category} label={direct ? 'Incentive per card' : `${c.category}, per card`} prefix="₹" keyboard="decimal-pad" value={c.incentive_rate} onChange={(v) => changeItem(list, item.key, { card_categories: item.card_categories.map((x, i) => (i === index ? { ...x, incentive_rate: v } : x)) })} />
        ))}
        {main && !direct && item.card_categories.length > 0 && (
          <Pills label="Which cards fill the target first" options={item.card_categories.map((c) => ({ value: c.category, label: c.category }))} selected={item.priority_category} onPress={(priority_category) => changeItem(list, item.key, { priority_category })} />
        )}
      </>
    );
  };

  const slabs = (item: Item) => {
    const list = item.target_slabs;
    const set = (target_slabs: FormSlab[]) => changeItem('products', item.key, { target_slabs });
    const edit = (index: number, patch: Partial<FormSlab>) => set(list.map((s, i) => (i === index ? { ...s, ...patch } : s)));
    return (
      <>
        <Text style={hint}>{list.length ? 'Slabs count only the cards above the target, and replace the rates above.' : 'Each card above the target earns its rate.'}</Text>
        {list.map((slab, index) => (
          <View key={index} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ flex: 1, fontSize: 13.5, fontWeight: '800', color: colors.text }}>Slab {index + 1}: from card {slabStart(list, index) + 1}</Text>
              {iconButton('trash', `Remove slab ${index + 1}`, () => set(list.filter((_, i) => i !== index)), colors.error)}
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}><Field label="To card" placeholder={index === list.length - 1 ? 'No limit' : ''} keyboard="number-pad" value={slab.max_target} onChange={(v) => edit(index, { max_target: v })} /></View>
              <View style={{ flex: 1 }}><Field label="Per card" prefix="₹" keyboard="decimal-pad" value={slab.incentive} onChange={(v) => edit(index, { incentive: v })} /></View>
            </View>
          </View>
        ))}
        <KitButton title="Add slab" icon="plus" outline disabled={list.length > 0 && !list[list.length - 1].max_target.trim()} onPress={() => set([...list, { max_target: '', incentive: '' }])} />
      </>
    );
  };

  return (
    <Sheet
      visible
      title={plan ? 'Edit incentive plan' : 'New incentive plan'}
      onClose={onClose}
      footer={(
        <View style={{ flex: 1, gap: 8 }}>
          {!!error && !!options && <Text accessibilityRole="alert" style={{ fontSize: 13, fontWeight: '600', color: colors.error }}>{error}</Text>}
          <KitButton title={plan ? 'Update plan' : 'Save plan'} onPress={save} busy={saving} disabled={!options} large />
        </View>
      )}
    >
      {!options ? <ListState loading={!error} error={error} /> : (
        <>
          <Pills label="Designation" options={DESIGNATIONS} selected={form.designation} onPress={changeDesignation} />

          <Text style={label}>Employees</Text>
          <View style={{ ...card, paddingVertical: 6 }}>
            {checkRow('all', form.all, 'All, including new joiners', '', () => change({ all: !form.all, employee_ids: [] }))}
            {!form.all && (
              <>
                <TouchableOpacity onPress={() => setPicking((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: picking }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, borderTopWidth: 1, borderTopColor: colors.border }}>
                  <Text style={{ flex: 1, fontSize: 14, fontWeight: '700', color: colors.primary }}>{form.employee_ids.length ? `${form.employee_ids.length} chosen` : 'Choose employees'}</Text>
                  <Icon name={picking ? 'chevron-up' : 'chevron-down'} size={17} color={colors.primary} />
                </TouchableOpacity>
                {picking && (
                  <>
                    <SearchBar value={search} onChange={setSearch} placeholder="Search name or code" />
                    {shownStaff.map((s) => {
                      const on = form.employee_ids.includes(s.id);
                      return checkRow(s.id, on, s.name, `${s.code || ''}${s.former ? ` (no longer an active ${designationLabel(form.designation)})` : ''}`, () => change({ employee_ids: on ? form.employee_ids.filter((id) => id !== s.id) : [...form.employee_ids, s.id] }));
                    })}
                    {!shownStaff.length && <Text style={{ ...hint, paddingVertical: 8 }}>{staff.length ? 'Nobody matches your search.' : `No active ${designationLabel(form.designation)} found.`}</Text>}
                  </>
                )}
              </>
            )}
          </View>

          <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>{dateBox('from', 'First day')}{dateBox('to', 'Last day')}</View>
          {dateOpen && <MonthCalendar key={dateOpen} value={form[dateOpen]} min={dateOpen === 'to' ? form.from : undefined} onPick={(day) => { change(dateOpen === 'from' ? { from: day, to: day > form.to ? lastDay(day.slice(0, 7)) : form.to } : { to: day }); setDateOpen(null); }} />}
          {!isWholeMonths(form.from, form.to) && <Text style={hint}>Only cards dated within these days count. A month covered only partly keeps its full monthly target.</Text>}
          {!!options.go_live_month && <Text style={hint}>Incentives are paid with the salary from {formatMonth(options.go_live_month)}.</Text>}

          <Text style={heading}>Products ({form.products.length} of {MAX_PRODUCTS})</Text>
          <Text style={hint}>Each product has its own target. Missing one pays ₹0 for that product only.{form.designation !== 'TC' ? ' Own and team cards count. The rate that fills the target first is also deducted for each card a TC is short.' : ''}</Text>
          {form.products.map((item, index) => (
            <View key={item.key} style={card}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                <Text style={{ flex: 1, fontSize: 14.5, fontWeight: '800', color: colors.text }}>Product {index + 1}{index === 0 ? ' (first priority)' : ''}</Text>
                {index > 0 && iconButton('arrow-up', `Move product ${index + 1} up`, () => moveUp(index))}
                {form.products.length > 1 && iconButton('trash', `Remove product ${index + 1}`, () => removeItem('products', item.key), colors.error)}
              </View>
              {bankAndRates('products', item, (
                <>
                  {form.designation === 'TC' && <Pills label="Target" options={[{ value: 'FIXED', label: 'Fixed cards' }, { value: 'SALARY_BASED', label: 'Based on salary' }]} selected={item.target_type} onPress={(target_type) => changeItem('products', item.key, { target_type })} />}
                  {item.target_type === 'SALARY_BASED'
                    ? <Field label="Target = monthly gross salary divided by" keyboard="decimal-pad" value={item.salary_divisor} onChange={(v) => changeItem('products', item.key, { salary_divisor: v })} />
                    : <Field label="Target cards per month" keyboard="number-pad" value={item.fixed_target} onChange={(v) => changeItem('products', item.key, { fixed_target: v })} />}
                </>
              ))}
              {!!item.bank_id && slabs(item)}
            </View>
          ))}
          {form.products.length < MAX_PRODUCTS && <KitButton title="Add product" icon="plus" outline onPress={() => change({ products: [...form.products, newItem()] })} />}

          <Text style={{ ...heading, marginTop: 18 }}>Cross-sale products</Text>
          <Text style={hint}>They unlock when the {firstBank || 'first priority'} target is met. Then every card earns its rate, from the first card.</Text>
          {form.cross_sales.map((item, index) => (
            <View key={item.key} style={card}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                <Text style={{ flex: 1, fontSize: 14.5, fontWeight: '800', color: colors.text }}>Cross-sale {index + 1}</Text>
                {iconButton('trash', `Remove cross-sale ${index + 1}`, () => removeItem('cross_sales', item.key), colors.error)}
              </View>
              {bankAndRates('cross_sales', item)}
            </View>
          ))}
          <KitButton title="Add cross-sale product" icon="plus" outline onPress={() => change({ cross_sales: [...form.cross_sales, newItem()] })} />

          <View style={{ height: 18 }} />
          <Field label="Description (optional)" value={form.description} onChange={(description) => change({ description })} multiline maxLength={MAX_DESCRIPTION} hint="Employees on this plan see it in My Incentives." />
        </>
      )}
    </Sheet>
  );
}
