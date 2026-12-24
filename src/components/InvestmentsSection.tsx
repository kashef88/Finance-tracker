import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  Text,
  View,
} from 'react-native';
import { useFinance } from '@/src/context/FinanceContext';
import {
  collectInvestmentYield,
  convertMoney,
  createInvestment,
  deleteInvestment,
  nextCertificatePayoutDate,
  sellInvestment,
  updateGoldAndMarketPrices,
  updateInvestment,
  updateInvestmentValuation,
} from '@/src/services/financeService';
import {
  InvestmentAssetType,
  InvestmentComputed,
  InvestmentMetadata,
} from '@/src/types/finance';
import { addMonthsYMD, daysBetweenTodayAnd, formatCurrency, formatDateShort, todayYMD } from '@/src/utils/format';
import {
  Button,
  Card,
  ChipRow,
  ChoiceChips,
  Divider,
  EmptyState,
  Field,
  Grid,
  KindTile,
  Section,
  StackBar,
} from '@/src/ui/kit';
import {
  MoneyKind,
  Palette,
  kindColors,
  radius,
  softShadow,
  space,
  tabular,
  type,
  usePalette,
  useThemedStyles,
} from '@/src/ui/theme';
import { useLayout } from '@/src/ui/layout';
import { confirmAction, notify } from '@/src/ui/dialog';
import { displayName, isRTL, t } from '@/src/i18n';
import { useHideFabsWhileVisible } from '@/src/ui/overlay';
import { SheetScroll } from '@/src/ui/sheetScroll';
import { GoalsSection } from '@/src/components/GoalsSection';

type IconName = React.ComponentProps<typeof KindTile>['icon'];
type Filter = 'all' | InvestmentAssetType;

const ASSET_TYPES: InvestmentAssetType[] = ['cd_tbill', 'gold', 'stock_fund', 'real_estate'];

const ASSET_META: Record<
  InvestmentAssetType,
  { label: string; plural: string; kind: MoneyKind; icon: IconName }
> = {
  cd_tbill: { label: t('Bank certificate'), plural: t('Certificates'), kind: 'savings', icon: 'ribbon' },
  gold: { label: t('Gold'), plural: t('Gold'), kind: 'gold', icon: 'diamond' },
  stock_fund: { label: t('Fund or shares'), plural: t('Funds & shares'), kind: 'fund', icon: 'trending-up' },
  real_estate: { label: t('Property'), plural: t('Property'), kind: 'property', icon: 'business' },
};

function signed(amount: number, code: string, compact = false) {
  return `${amount >= 0 ? '+' : ''}${formatCurrency(amount, code, compact)}`;
}

export function InvestmentsSection() {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const { investments, debitAccounts, installmentPlans, settings, currencies, refreshAll } = useFinance();
  const base = settings.base_currency;
  const rateOf = (code: string) =>
    code === base ? 1 : currencies.find((x) => x.code === code)?.exchange_rate_to_base || 1;

  const [filterType, setFilterType] = useState<Filter>('all');
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingFullInv, setEditingFullInv] = useState<InvestmentComputed | null>(null);
  const [showGoldUpdater, setShowGoldUpdater] = useState(false);
  const [editingInv, setEditingInv] = useState<InvestmentComputed | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Gold price form
  const [gold24k, setGold24k] = useState(String(settings.gold_24k_price_base));
  const [gold21k, setGold21k] = useState(String(settings.gold_21k_price_base));

  // Update single value
  const [newValuationInput, setNewValuationInput] = useState('');

  // Add item form
  const [assetType, setAssetType] = useState<InvestmentAssetType>('cd_tbill');
  const [invName, setInvName] = useState('');
  const [invPrincipal, setInvPrincipal] = useState('');
  const [invValuation, setInvValuation] = useState('');
  const [cdBank, setCdBank] = useState('');
  const [cdRate, setCdRate] = useState('');
  const [cdMonths, setCdMonths] = useState('12');
  const [goldKarat, setGoldKarat] = useState<'24K' | '21K' | '18K'>('24K');
  const [goldGrams, setGoldGrams] = useState('');
  const [stockTicker, setStockTicker] = useState('');
  const [stockUnits, setStockUnits] = useState('');
  const [linkedLoanId, setLinkedLoanId] = useState<string | null>(null);
  const [invCurrency, setInvCurrency] = useState(base);
  const [paidFromId, setPaidFromId] = useState('');
  const [alreadyOwned, setAlreadyOwned] = useState(false);
  const [cdStart, setCdStart] = useState(todayYMD());
  const [cdFrequency, setCdFrequency] = useState<'monthly' | 'quarterly' | 'annually' | 'maturity'>('monthly');
  const [payoutAccountId, setPayoutAccountId] = useState('');
  const [sellingInv, setSellingInv] = useState<InvestmentComputed | null>(null);
  const [sellAmount, setSellAmount] = useState('');
  const [sellAccountId, setSellAccountId] = useState('');

  const gold18k = Number(((settings.gold_24k_price_base * 18) / 24).toFixed(2));
  const goldPrice = (karat: '24K' | '21K' | '18K') =>
    karat === '21K' ? settings.gold_21k_price_base : karat === '18K' ? gold18k : settings.gold_24k_price_base;

  const totalValuation = investments.reduce((acc, i) => acc + i.current_valuation * rateOf(i.currency_code), 0);

  const byType = ASSET_TYPES.map((asset) => {
    const items = investments.filter((i) => i.asset_type === asset);
    return {
      type: asset,
      count: items.length,
      value: items.reduce((a, b) => a + b.current_valuation * rateOf(b.currency_code), 0),
      color: kindColors(c, ASSET_META[asset].kind).fg,
    };
  });

  const filteredInvestments = investments.filter((inv) =>
    filterType === 'all' ? true : inv.asset_type === filterType
  );

  const filterOptions: { value: Filter; label: string; count?: number }[] = [
    { value: 'all', label: t('All'), count: investments.length },
    ...byType.map((item) => ({ value: item.type as Filter, label: ASSET_META[item.type].plural, count: item.count })),
  ];

  const standalonePlans = installmentPlans.filter((p) => p.source_type === 'standalone');
  const hasGold = investments.some((i) => i.asset_type === 'gold');

  /* ---------------------------- actions ---------------------------- */

  const openGoldUpdater = () => {
    setGold24k(String(settings.gold_24k_price_base));
    setGold21k(String(settings.gold_21k_price_base));
    setShowGoldUpdater(true);
  };

  const handleSaveGoldPrices = async () => {
    const p24 = Number(gold24k);
    const p21 = Number(gold21k);
    if (!p24 || p24 <= 0) {
      notify(t('Enter a price'), t('Type today’s 24K gold price per gram.'));
      return;
    }
    setBusy('gold');
    try {
      await updateGoldAndMarketPrices({
        gold_24k_price_base: p24,
        gold_21k_price_base: p21 > 0 ? p21 : Number(((p24 * 21) / 24).toFixed(0)),
      });
      setShowGoldUpdater(false);
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const resetAddForm = () => {
    setInvName('');
    setInvPrincipal('');
    setInvValuation('');
    setGoldGrams('');
    setStockTicker('');
    setStockUnits('');
    setLinkedLoanId(null);
    setInvCurrency(base);
    setPaidFromId(debitAccounts[0]?.id || '');
    setAlreadyOwned(false);
    setCdStart(todayYMD());
    setCdFrequency('monthly');
    setPayoutAccountId(debitAccounts[0]?.id || '');
    setCdMonths('12');
    setCdBank('');
    setCdRate('');
  };

  const openAddInvestment = () => {
    setEditingFullInv(null);
    resetAddForm();
    setShowAddModal(true);
  };

  const openEditInvestment = (inv: InvestmentComputed) => {
    setEditingFullInv(inv);
    setAssetType(inv.asset_type);
    setInvName(inv.name);
    setInvPrincipal(String(inv.principal_cost));
    setInvValuation(String(inv.current_valuation));
    setCdBank(inv.metadata.bank_name || '');
    setCdRate(String(inv.metadata.interest_rate_annual ?? ''));
    const start = inv.metadata.start_date || todayYMD();
    const end = inv.metadata.maturity_date;
    let months = 12;
    if (end && start) {
      const [sy, sm] = start.split('-').map(Number);
      const [ey, em] = end.split('-').map(Number);
      months = Math.max(1, (ey - sy) * 12 + (em - sm));
    }
    setCdMonths(String(months));
    setCdStart(start);
    setCdFrequency(inv.metadata.payout_frequency || 'monthly');
    setPayoutAccountId(inv.metadata.linked_debit_account_id || debitAccounts[0]?.id || '');
    setInvCurrency(inv.currency_code || base);
    setPaidFromId(inv.metadata.paid_from_debit_account_id || debitAccounts[0]?.id || '');
    setAlreadyOwned(!inv.metadata.paid_from_debit_account_id);
    setGoldKarat((inv.metadata.karat as '24K' | '21K' | '18K') || '24K');
    setGoldGrams(String(inv.metadata.weight_grams ?? ''));
    setStockTicker(inv.metadata.ticker || '');
    setStockUnits(String(inv.metadata.units ?? ''));
    setLinkedLoanId(inv.metadata.linked_installment_plan_id ?? null);
    setShowAddModal(true);
  };

  const handleDeleteInvestment = async () => {
    if (!editingFullInv) return;
    const ok = await confirmAction(
      t('Delete {a}?', { a: editingFullInv.name }),
      editingFullInv.metadata.paid_from_debit_account_id
        ? t('This removes it and puts the original amount back into the account it came from.')
        : t('This removes this item from your savings and gold list.'),
      'Delete',
      true
    );
    if (!ok) return;
    setBusy('create');
    try {
      await deleteInvestment(editingFullInv.id);
      setEditingFullInv(null);
      setShowAddModal(false);
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not delete that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const handleCreateInvestment = async () => {
    if (!invName.trim()) {
      notify(t('Add a name'), t('Give this item a name you will recognise.'));
      return;
    }

    let cost = Number(invPrincipal) || 0;
    let currentVal = Number(invValuation) || cost;
    const metadata: InvestmentMetadata = {};

    if (assetType === 'cd_tbill') {
      if (cost <= 0) {
        notify(t('Add the amount'), t('Enter how much you put into this certificate.'));
        return;
      }
      if (!(Number(cdRate) > 0)) {
        notify(t('Add the yearly return'), t('Enter the yearly rate the bank pays, for example 27.'));
        return;
      }
      const rate = Number(cdRate);
      const start = /^\d{4}-\d{2}-\d{2}$/.test(cdStart) ? cdStart : todayYMD();
      const payout =
        cdFrequency === 'quarterly'
          ? Number(((cost * (rate / 100)) / 4).toFixed(2))
          : cdFrequency === 'annually'
          ? Number((cost * (rate / 100)).toFixed(2))
          : cdFrequency === 'maturity'
          ? 0
          : Number(((cost * (rate / 100)) / 12).toFixed(2));
      metadata.bank_name = cdBank.trim();
      metadata.interest_rate_annual = rate;
      metadata.payout_frequency = cdFrequency;
      metadata.start_date = start;
      metadata.maturity_date = addMonthsYMD(start, Number(cdMonths) || 12);
      metadata.expected_monthly_yield = payout;
      metadata.linked_debit_account_id = payoutAccountId || debitAccounts[0]?.id || null;
      currentVal = cost;
    } else if (assetType === 'gold') {
      const grams = Number(goldGrams) || 0;
      if (!(grams > 0)) {
        notify(t('Add the weight'), t('Enter how many grams of gold you have.'));
        return;
      }
      const priceInBase = goldPrice(goldKarat);
      const pricePerGram = convertMoney(priceInBase, base, invCurrency, Object.fromEntries(currencies.map((c) => [c.code, c.is_base ? 1 : c.exchange_rate_to_base])));
      if (!cost && grams > 0) cost = grams * pricePerGram;
      currentVal = grams > 0 ? grams * pricePerGram : currentVal;
      metadata.karat = goldKarat;
      metadata.weight_grams = grams;
      metadata.buy_price_per_gram = grams > 0 ? Number((cost / grams).toFixed(2)) : pricePerGram;
      metadata.current_price_per_gram = pricePerGram;
    } else if (assetType === 'stock_fund') {
      const units = Number(stockUnits) || 1;
      metadata.ticker = stockTicker.trim() || invName.trim();
      metadata.units = units;
      metadata.average_buy_price = Number((cost / units).toFixed(2));
      metadata.current_unit_price = Number((currentVal / units).toFixed(2));
    } else if (assetType === 'real_estate') {
      metadata.linked_installment_plan_id = linkedLoanId;
    }

    if (cost <= 0 && currentVal <= 0) {
      notify(t('Add the amount'), t('Enter what you paid or what it is worth today.'));
      return;
    }

    if (!editingFullInv && !alreadyOwned) {
      const paid = debitAccounts.find((a) => a.id === (paidFromId || debitAccounts[0]?.id));
      if (paid && cost > 0) {
        const rateMap = Object.fromEntries(currencies.map((cur) => [cur.code, cur.is_base ? 1 : cur.exchange_rate_to_base]));
        const costInAccount = convertMoney(cost, invCurrency || base, paid.currency_code, rateMap);
        if (costInAccount > paid.current_balance) {
          const ok = await confirmAction(
            t('This is more than {a} has', { a: paid.name }),
            t('{a} has {b}. Saving will make that balance negative.', {
              a: paid.name,
              b: formatCurrency(paid.current_balance, paid.currency_code),
            }),
            t('Save anyway')
          );
          if (!ok) return;
        }
      }
    }

    setBusy('create');
    try {
      if (editingFullInv) {
        await updateInvestment(editingFullInv.id, {
          name: invName,
          principal_cost: cost,
          current_valuation: currentVal,
          currency_code: invCurrency || base,
          metadata: { ...editingFullInv.metadata, ...metadata },
        });
      } else {
        await createInvestment({
          name: invName,
          asset_type: assetType,
          currency_code: invCurrency || base,
          principal_cost: cost,
          current_valuation: currentVal,
          metadata,
          deduct_from_debit_account_id: alreadyOwned ? null : paidFromId || debitAccounts[0]?.id || null,
        });
      }
      resetAddForm();
      setEditingFullInv(null);
      setShowAddModal(false);
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const handleCollectYield = async (inv: InvestmentComputed) => {
    const destId = inv.metadata.linked_debit_account_id || payoutAccountId || debitAccounts[0]?.id;
    const dest = debitAccounts.find((a) => a.id === destId);
    if (!destId) {
      notify(t('Add a bank or cash account first'), t('Payouts go into your bank or cash account.'));
      return;
    }
    const yieldAmt = inv.metadata.expected_monthly_yield || 0;
    const due = nextCertificatePayoutDate(inv);
    if (yieldAmt <= 0 || !due) return;

    const ok = await confirmAction(
      t('Record this payout?'),
      t('{a} from {b} goes into {c}.', { a: formatCurrency(yieldAmt, inv.currency_code), b: inv.name, c: dest?.name ?? t('your account') }),
      t('Add payout')
    );
    if (!ok) return;

    setBusy(`yield:${inv.id}`);
    try {
      await collectInvestmentYield({
        investment_id: inv.id,
        amount: yieldAmt,
        target_debit_account_id: destId,
        payout_date: due,
      });
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const openValuationEdit = (inv: InvestmentComputed) => {
    setEditingInv(inv);
    setNewValuationInput(String(inv.current_valuation));
  };

  const handleSaveValuationEdit = async () => {
    if (!editingInv) return;
    const val = Number(newValuationInput);
    if (!newValuationInput.trim() || !Number.isFinite(val) || val < 0) {
      notify(t('Check the value'), t('Enter what this is worth today, using numbers only.'));
      return;
    }
    setBusy('value');
    try {
      await updateInvestmentValuation(editingInv.id, val);
      setEditingInv(null);
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  /* ----------------------------- render ---------------------------- */

  return (
    <>
      <Section
        title={t('Savings & Gold')}
        detail={
          investments.length
            ? `${formatCurrency(totalValuation, base, true)} · ${investments.length === 1 ? t('1 item') : t('{a} items', { a: investments.length })}`
            : t('Certificates, gold, funds or property')
        }
        action={
          <View style={{ flexDirection: 'row', gap: space.xs }}>
            {hasGold ? (
              <Button
                size="sm"
                variant="plain"
                icon="pencil"
                label={t('24K gold {a}/g', { a: formatCurrency(settings.gold_24k_price_base, base, true) })}
                onPress={openGoldUpdater}
                accessibilityLabel={t('Update today’s gold price')}
              />
            ) : null}
            <Button
              size="sm"
              variant="secondary"
              icon="add"
              label={t('Add')}
              onPress={openAddInvestment}
              accessibilityLabel={t('Add savings, gold or property')}
            />
          </View>
        }
      >
        {investments.length === 0 ? (
          <Card padded={false}>
            <EmptyState
              icon="wallet-outline"
              title={t('Nothing saved here yet')}
              body={t('Add a bank certificate, gold, a fund or property to see what it’s worth.')}
              action={<Button icon="add" label={t('Add savings or gold')} onPress={openAddInvestment} />}
            />
          </Card>
        ) : (
          <>
            {totalValuation > 0 ? (
              <Card>
                <Text style={s.cardTitle}>{t('How it’s split')}</Text>
                <View style={{ marginTop: space.sm, marginBottom: space.md }}>
                  <StackBar
                    height={10}
                    total={totalValuation}
                    parts={byType.map((item) => ({ value: item.value, color: item.color }))}
                  />
                </View>
                <View style={s.legend}>
                  {byType
                    .filter((item) => item.value > 0)
                    .map((item) => (
                      <View key={item.type} style={s.legendItem}>
                        <View style={[s.legendDot, { backgroundColor: item.color }]} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={s.legendLabel} numberOfLines={1}>
                            {ASSET_META[item.type].plural}
                          </Text>
                          <Text style={s.legendValue} numberOfLines={1}>
                            {Math.round((item.value / totalValuation) * 100)}% · {formatCurrency(item.value, base, true)}
                          </Text>
                        </View>
                      </View>
                    ))}
                </View>
              </Card>
            ) : null}

            <ChipRow options={filterOptions} value={filterType} onChange={setFilterType} />
            {filteredInvestments.length === 0 ? (
              <Card padded={false}>
                <EmptyState
                  icon={filterType === 'all' ? 'wallet-outline' : ASSET_META[filterType].icon}
                  title={`No ${filterType === 'all' ? 'items' : ASSET_META[filterType].plural.toLowerCase()} yet`}
                />
              </Card>
            ) : (
              <Grid min={340}>
                {filteredInvestments.map((inv) => (
                  <HoldingCard
                    key={inv.id}
                    inv={inv}
                    payoutBusy={busy === `yield:${inv.id}`}
                    onPayout={() => handleCollectYield(inv)}
                    onUpdate={() => openValuationEdit(inv)}
                    onEdit={() => openEditInvestment(inv)}
                    onSell={() => {
                      setSellingInv(inv);
                      setSellAmount(String(inv.current_valuation));
                      setSellAccountId(inv.metadata.linked_debit_account_id || debitAccounts[0]?.id || '');
                    }}
                  />
                ))}
              </Grid>
            )}
          </>
        )}
      </Section>

      <GoalsSection />

      {/* Sheet: today's gold price */}
      <Sheet
        visible={showGoldUpdater}
        onClose={() => setShowGoldUpdater(false)}
        title={t('Today’s gold price')}
        subtitle={t('Updates the value of all your gold.')}
        primaryLabel="Update gold"
        onPrimary={handleSaveGoldPrices}
        loading={busy === 'gold'}
      >
        <Field
          label={t('24K per gram ({a})', { a: base })}
          keyboardType="decimal-pad"
          inputStyle={tabular}
          value={gold24k}
          onChangeText={(v) => {
            setGold24k(v);
            const num = Number(v);
            if (num > 0) setGold21k(String(Math.round((num * 21) / 24)));
          }}
        />
        <Field
          label={t('21K per gram ({a})', { a: base })}
          hint={t('Filled in from the 24K price. Change it if your shop’s price differs.')}
          keyboardType="decimal-pad"
          inputStyle={tabular}
          value={gold21k}
          onChangeText={setGold21k}
        />
      </Sheet>

      {/* Sheet: update one item's value */}
      <Sheet
        visible={!!editingInv}
        onClose={() => setEditingInv(null)}
        title={t('Update value')}
        subtitle={editingInv?.name}
        primaryLabel="Save value"
        onPrimary={handleSaveValuationEdit}
        loading={busy === 'value'}
      >
        <Field
          label={t('Worth today ({a})', { a: editingInv?.currency_code ?? base })}
          hint={
            editingInv
              ? t('You put in {a}', { a: formatCurrency(editingInv.principal_cost, editingInv.currency_code) })
              : undefined
          }
          keyboardType="decimal-pad"
          inputStyle={tabular}
          value={newValuationInput}
          onChangeText={setNewValuationInput}
          autoFocus
        />
      </Sheet>

      {/* Sheet: add / edit savings, gold or property */}
      <Sheet
        visible={showAddModal}
        onClose={() => {
          setShowAddModal(false);
          setEditingFullInv(null);
        }}
        title={editingFullInv ? t('Edit this item') : t('Add savings, gold or property')}
        primaryLabel={editingFullInv ? t('Save changes') : t('Save item')}
        onPrimary={handleCreateInvestment}
        onDelete={editingFullInv ? handleDeleteInvestment : undefined}
        loading={busy === 'create'}
      >
        {!editingFullInv ? (
          <View style={{ gap: 6 }}>
            <Text style={s.fieldLabel}>{t('Type')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {ASSET_TYPES.map((item) => {
                const on = assetType === item;
                return (
                  <Pressable
                    key={item}
                    onPress={() => setAssetType(item)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    style={{
                      width: '48.5%',
                      flexGrow: 1,
                      minHeight: 44,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      borderRadius: radius.md,
                      borderWidth: 1.5,
                      borderColor: on ? c.tint : c.border,
                      backgroundColor: on ? c.tintSoft : c.surface,
                      justifyContent: 'center',
                    }}
                  >
                    <Text
                      style={{
                        ...type.subhead,
                        fontWeight: '600',
                        color: on ? c.tint : c.ink,
                        textAlign: isRTL() ? 'right' : 'left',
                      }}
                      numberOfLines={2}
                    >
                      {ASSET_META[item].label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        <Field
          label={t('Name')}
          value={invName}
          onChangeText={setInvName}
          placeholder={
            assetType === 'cd_tbill'
              ? t('e.g. NBE 27% certificate')
              : assetType === 'gold'
              ? t('e.g. 24K gold bar 20g')
              : assetType === 'stock_fund'
              ? t('e.g. Azimut gold fund')
              : t('e.g. New Cairo apartment')
          }
        />

        <FieldRow>
          <Field
            style={s.rowField}
            label={t('Amount paid')}
            hint={assetType === 'gold' ? t('Leave empty to pay today’s gold price from the account.') : undefined}
            keyboardType="decimal-pad"
            inputStyle={tabular}
            value={invPrincipal}
            onChangeText={setInvPrincipal}
            placeholder="0.00"
          />
          {assetType !== 'cd_tbill' && assetType !== 'gold' ? (
            <Field
              style={s.rowField}
              label={t('Worth today')}
              hint={t('Leave empty if the same')}
              keyboardType="decimal-pad"
              inputStyle={tabular}
              value={invValuation}
              onChangeText={setInvValuation}
              placeholder="0.00"
            />
          ) : null}
        </FieldRow>

        {currencies.length > 1 ? (
          <View style={{ gap: 6 }}>
            <Text style={s.fieldLabel}>{t('Currency')}</Text>
            <ChoiceChips
              value={invCurrency}
              onChange={(code) => {
                if (code !== invCurrency) {
                  const rateMap = Object.fromEntries(
                    currencies.map((cur) => [cur.code, cur.is_base ? 1 : cur.exchange_rate_to_base])
                  );
                  const principal = Number(invPrincipal) || 0;
                  const valuation = Number(invValuation) || principal;
                  if (principal) setInvPrincipal(String(convertMoney(principal, invCurrency, code, rateMap)));
                  if (valuation) setInvValuation(String(convertMoney(valuation, invCurrency, code, rateMap)));
                }
                setInvCurrency(code);
              }}
              options={currencies.map((cur) => ({ value: cur.code, label: cur.code }))}
            />
          </View>
        ) : null}

        {!editingFullInv ? (
          <>
            <View style={{ gap: 6 }}>
              <Text style={s.fieldLabel}>{t('Where did the money come from?')}</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {([
                  { owned: false, label: t('Take it from an account') },
                  { owned: true, label: t('I already have this') },
                ] as const).map((opt) => {
                  const on = alreadyOwned === opt.owned;
                  return (
                    <Pressable
                      key={opt.label}
                      onPress={() => setAlreadyOwned(opt.owned)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      style={{
                        flex: 1,
                        minHeight: 44,
                        paddingHorizontal: 8,
                        paddingVertical: 8,
                        borderRadius: radius.md,
                        borderWidth: 1.5,
                        borderColor: on ? c.tint : c.border,
                        backgroundColor: on ? c.tintSoft : c.surface,
                        justifyContent: 'center',
                      }}
                    >
                      <Text
                        style={{ ...type.subhead, fontWeight: '600', color: on ? c.tint : c.ink, textAlign: 'center' }}
                        numberOfLines={2}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
            {!alreadyOwned && debitAccounts.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Text style={s.fieldLabel}>{t('Paid from')}</Text>
                <ChoiceChips
                  value={paidFromId || debitAccounts[0]?.id || ''}
                  onChange={setPaidFromId}
                  options={debitAccounts.map((a) => ({
                    value: a.id,
                    label: displayName(a.name),
                    sub: formatCurrency(a.current_balance, a.currency_code, true),
                  }))}
                />
              </View>
            ) : null}
          </>
        ) : null}

        {assetType === 'cd_tbill' ? (
          <>
            <FieldRow>
              <Field
                style={s.rowField}
                label={t('Yearly return (%)')}
                keyboardType="decimal-pad"
                inputStyle={tabular}
                value={cdRate}
                onChangeText={setCdRate}
                placeholder={t('e.g. 27')}
              />
              <Field
                style={s.rowField}
                label={t('Length (months)')}
                keyboardType="numeric"
                inputStyle={tabular}
                value={cdMonths}
                onChangeText={setCdMonths}
              />
            </FieldRow>
            <Text style={s.hint}>{t('The yearly rate the bank pays.')}</Text>
            <FieldRow>
              <Field
                style={s.rowField}
                label={t('Bank (optional)')}
                value={cdBank}
                onChangeText={setCdBank}
                placeholder={t('e.g. NBE')}
              />
              <Field
                style={s.rowField}
                label={t('Started on')}
                value={cdStart}
                onChangeText={setCdStart}
                placeholder="2026-03-15"
                autoCapitalize="none"
              />
            </FieldRow>
            <Text style={s.hint}>{t('Year-month-day, for example 2026-03-15')}</Text>
            <View style={{ gap: 6 }}>
              <Text style={s.fieldLabel}>{t('How often it pays')}</Text>
              <ChoiceChips
                value={cdFrequency}
                onChange={setCdFrequency}
                options={[
                  { value: 'monthly', label: t('Every month') },
                  { value: 'quarterly', label: t('Every 3 months') },
                  { value: 'annually', label: t('Once a year') },
                  { value: 'maturity', label: t('When it ends') },
                ]}
              />
            </View>
            {debitAccounts.length > 0 && cdFrequency !== 'maturity' ? (
              <View style={{ gap: 6 }}>
                <Text style={s.fieldLabel}>{t('Payout goes into')}</Text>
                <ChoiceChips
                  value={payoutAccountId || debitAccounts[0]?.id || ''}
                  onChange={setPayoutAccountId}
                  options={debitAccounts.map((a) => ({ value: a.id, label: displayName(a.name) }))}
                />
              </View>
            ) : null}
            {Number(invPrincipal) > 0 && Number(cdRate) > 0 && cdFrequency !== 'maturity' ? (
              <Text style={s.preview}>
                Pays about{' '}
                {formatCurrency(
                  cdFrequency === 'quarterly'
                    ? Number((((Number(invPrincipal) || 0) * ((Number(cdRate) || 0) / 100)) / 4).toFixed(2))
                    : cdFrequency === 'annually'
                    ? Number((((Number(invPrincipal) || 0) * ((Number(cdRate) || 0) / 100))).toFixed(2))
                    : Number((((Number(invPrincipal) || 0) * ((Number(cdRate) || 0) / 100)) / 12).toFixed(2)),
                  invCurrency
                )}{' '}
                {cdFrequency === 'quarterly' ? t('every 3 months') : cdFrequency === 'annually' ? t('a year') : t('a month')}
                {debitAccounts.find((a) => a.id === (payoutAccountId || debitAccounts[0]?.id))
                  ? ` ${t('into {a}', { a: debitAccounts.find((a) => a.id === (payoutAccountId || debitAccounts[0]?.id))!.name })}`
                  : ''}
                .
              </Text>
            ) : null}
          </>
        ) : null}

        {assetType === 'gold' ? (
          <>
            <View style={{ gap: 6 }}>
              <Text style={s.fieldLabel}>{t('Karat')}</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {([
                  { value: '24K' as const, price: settings.gold_24k_price_base },
                  { value: '21K' as const, price: settings.gold_21k_price_base },
                  { value: '18K' as const, price: gold18k },
                ]).map((opt) => {
                  const on = goldKarat === opt.value;
                  return (
                    <Pressable
                      key={opt.value}
                      onPress={() => setGoldKarat(opt.value)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      style={{
                        flex: 1,
                        minHeight: 44,
                        paddingHorizontal: 8,
                        paddingVertical: 8,
                        borderRadius: radius.md,
                        borderWidth: 1.5,
                        borderColor: on ? c.tint : c.border,
                        backgroundColor: on ? c.tintSoft : c.surface,
                        justifyContent: 'center',
                      }}
                    >
                      <Text style={{ ...type.subhead, fontWeight: '600', color: on ? c.tint : c.ink }} numberOfLines={1}>
                        {opt.value}
                      </Text>
                      <Text style={{ ...type.caption, ...tabular, color: on ? c.tint : c.ink3 }} numberOfLines={1}>
                        {formatCurrency(opt.price, base)}/g
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
            <Field
              label={t('Weight in grams')}
              hint={t('How many grams you have.')}
              keyboardType="decimal-pad"
              inputStyle={tabular}
              value={goldGrams}
              onChangeText={setGoldGrams}
              placeholder="0.00"
            />
          </>
        ) : null}

        {assetType === 'stock_fund' ? (
          <FieldRow>
            <Field
              style={s.rowField}
              label={t('Fund or share code')}
              value={stockTicker}
              onChangeText={setStockTicker}
              placeholder={t('EGX30')}
              autoCapitalize="characters"
            />
            <Field
              style={s.rowField}
              label={t('Units')}
              keyboardType="decimal-pad"
              inputStyle={tabular}
              value={stockUnits}
              onChangeText={setStockUnits}
              placeholder="0.00"
            />
          </FieldRow>
        ) : null}

        {assetType === 'real_estate' ? (
          <View style={{ gap: 6 }}>
            <Text style={s.fieldLabel}>{t('Still paying for it?')}</Text>
            <ChoiceChips<string>
              value={linkedLoanId ?? 'none'}
              onChange={(v) => setLinkedLoanId(v === 'none' ? null : v)}
              options={[
                { value: 'none', label: t('Fully paid') },
                ...standalonePlans.map((p) => ({ value: p.id, label: p.title })),
              ]}
            />
            {standalonePlans.length ? (
              <Text style={s.hint}>{t('Pick its monthly plan so what you still owe is taken off.')}</Text>
            ) : null}
          </View>
        ) : null}
      </Sheet>

      <Sheet
        visible={!!sellingInv}
        onClose={() => setSellingInv(null)}
        title={sellingInv?.asset_type === 'cd_tbill' ? t('Cash out') : t('Sell')}
        subtitle={sellingInv?.name}
        primaryLabel={sellingInv?.asset_type === 'cd_tbill' ? t('Cash out') : t('Sell')}
        onPrimary={async () => {
          if (!sellingInv) return;
          const amt = Number(sellAmount);
          if (!(amt > 0)) {
            notify(t('Enter an amount'), t('Enter how much you received.'));
            return;
          }
          if (!sellAccountId) {
            notify(t('Choose an account'), t('Pick the account the money goes into.'));
            return;
          }
          setBusy('sell');
          try {
            await sellInvestment({
              investment_id: sellingInv.id,
              amount: amt,
              target_debit_account_id: sellAccountId,
            });
            setSellingInv(null);
            await refreshAll();
          } catch (e: any) {
            notify(t('Could not save that'), e?.message || t('Please try again.'));
          } finally {
            setBusy(null);
          }
        }}
        loading={busy === 'sell'}
      >
        <Field
          label={t('Amount received ({a})', { a: sellingInv?.currency_code ?? base })}
          keyboardType="decimal-pad"
          inputStyle={tabular}
          value={sellAmount}
          onChangeText={setSellAmount}
        />
        {debitAccounts.length > 0 ? (
          <View style={{ gap: 6 }}>
            <Text style={s.fieldLabel}>{t('Goes into')}</Text>
            <ChoiceChips
              value={sellAccountId || debitAccounts[0]?.id || ''}
              onChange={setSellAccountId}
              options={debitAccounts.map((a) => ({
                value: a.id,
                label: displayName(a.name),
                sub: formatCurrency(a.current_balance, a.currency_code, true),
              }))}
            />
          </View>
        ) : (
          <Text style={s.hint}>{t('Add a bank or cash account first')}</Text>
        )}
      </Sheet>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Holding card                                                        */
/* ------------------------------------------------------------------ */

function HoldingCard({
  inv,
  payoutBusy,
  onPayout,
  onUpdate,
  onEdit,
  onSell,
}: {
  inv: InvestmentComputed;
  payoutBusy: boolean;
  onPayout: () => void;
  onUpdate: () => void;
  onEdit: () => void;
  onSell: () => void;
}) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const meta = ASSET_META[inv.asset_type];
  const m = inv.metadata;
  const code = inv.currency_code;
  const up = inv.unrealized_pnl >= 0;
  const monthly = m.expected_monthly_yield || 0;
  const ended = Boolean(m.maturity_date && m.maturity_date < todayYMD());
  const nextPayout = inv.asset_type === 'cd_tbill' ? nextCertificatePayoutDate(inv) : null;
  const paysNow =
    inv.asset_type === 'cd_tbill' &&
    monthly > 0 &&
    Boolean(nextPayout && (daysBetweenTodayAnd(nextPayout) <= 45 || ended));

  const subtitle =
    inv.asset_type === 'cd_tbill' && m.bank_name
      ? `${meta.label} · ${m.bank_name}`
      : inv.asset_type === 'stock_fund' && m.ticker && m.ticker !== inv.name
      ? `${meta.label} · ${m.ticker}`
      : meta.label;

  let stats: { label: string; value: string; color?: string }[] = [];
  if (inv.asset_type === 'cd_tbill') {
    stats = [
      { label: t('Yearly return'), value: `${m.interest_rate_annual ?? 0}%`, color: c.income },
      {
        label:
          m.payout_frequency === 'quarterly'
            ? t('Pays every 3 months')
            : m.payout_frequency === 'annually'
            ? t('Pays once a year')
            : m.payout_frequency === 'maturity'
            ? t('Pays when it ends')
            : t('Pays monthly'),
        value: m.payout_frequency === 'maturity' ? '—' : formatCurrency(monthly, code),
      },
      { label: ended ? t('Ended') : t('Ends'), value: m.maturity_date ? formatDateShort(m.maturity_date) : '—' },
    ];
  } else if (inv.asset_type === 'gold') {
    stats = [
      { label: t('Weight'), value: `${m.weight_grams ?? 0} g · ${m.karat ?? '24K'}` },
      { label: t('Bought at'), value: `${formatCurrency(m.buy_price_per_gram || 0, code)}/g` },
      { label: t('Today'), value: `${formatCurrency(m.current_price_per_gram || 0, code)}/g` },
    ];
  } else if (inv.asset_type === 'stock_fund') {
    stats = [
      { label: t('Units'), value: String(m.units ?? 0) },
      { label: t('Bought at'), value: formatCurrency(m.average_buy_price || 0, code) },
      { label: t('Today'), value: formatCurrency(m.current_unit_price || 0, code) },
    ];
  } else {
    stats = [
      { label: t('Paid'), value: formatCurrency(inv.principal_cost, code, true) },
      { label: t('Yours'), value: formatCurrency(inv.net_equity, code, true), color: c.income },
    ];
    if (inv.linked_liability_remaining > 0) {
      stats.push({ label: t('Still owed'), value: formatCurrency(inv.linked_liability_remaining, code, true), color: c.due });
    }
  }

  return (
    <Card padded={false}>
      <View style={s.holdTop}>
        <KindTile kind={meta.kind} icon={meta.icon} size={44} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.holdName} numberOfLines={3}>
            {inv.name}
          </Text>
          <Text style={s.holdType} numberOfLines={2}>
            {subtitle}
          </Text>
        </View>
        <View style={s.holdRight}>
          <Text style={s.holdValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {formatCurrency(inv.current_valuation, code)}
          </Text>
          <Text
            style={[s.holdGrowth, { color: inv.unrealized_pnl === 0 ? c.ink3 : up ? c.income : c.due }]}
            numberOfLines={1}
          >
            {signed(inv.unrealized_pnl, code, true)} ({inv.unrealized_pnl_percent}%)
          </Text>
        </View>
      </View>

      <View style={s.stats}>
        {stats.map((st) => (
          <View key={st.label} style={s.stat}>
            <Text style={s.statLabel} numberOfLines={1}>
              {st.label}
            </Text>
            <Text
              style={[s.statValue, st.color ? { color: st.color } : null]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {st.value}
            </Text>
          </View>
        ))}
      </View>

      <Divider />
      <View style={s.actions}>
        {paysNow ? (
          <Button
            size="sm"
            variant="income"
            icon="arrow-down"
            label={t('Add payout')}
            loading={payoutBusy}
            onPress={onPayout}
            accessibilityLabel={t('Add payout of {a} from {b}', { a: formatCurrency(monthly, code), b: inv.name })}
          />
        ) : null}
        <Button
          size="sm"
          variant="secondary"
          icon="cash-outline"
          label={inv.asset_type === 'cd_tbill' ? t('Cash out') : t('Sell')}
          onPress={onSell}
          accessibilityLabel={
            inv.asset_type === 'cd_tbill' ? t('Cash out {a}', { a: inv.name }) : t('Sell {a}', { a: inv.name })
          }
        />
        <Button
          size="sm"
          variant="secondary"
          icon="trending-up-outline"
          label={t('Update value')}
          onPress={onUpdate}
          accessibilityLabel={t('Update value of {a}', { a: inv.name })}
        />
        <Button
          size="sm"
          variant="plain"
          icon="create-outline"
          label={t('Edit')}
          onPress={onEdit}
          accessibilityLabel={t('Edit {a}', { a: inv.name })}
        />
      </View>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Sheet + field row                                                   */
/* ------------------------------------------------------------------ */

function FieldRow({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{children}</View>;
}

function Sheet({
  visible,
  onClose,
  title,
  subtitle,
  primaryLabel,
  onPrimary,
  onDelete,
  loading,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  primaryLabel: string;
  onPrimary: () => void;
  onDelete?: () => void;
  loading?: boolean;
  children: React.ReactNode;
}) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const { gutter, height, hasSidebar } = useLayout();
  useHideFabsWhileVisible(visible);
  const [headH, setHeadH] = useState(52);
  const [footH, setFootH] = useState(onDelete && !hasSidebar ? 120 : 64);
  const pad = space.xs;
  // Use nearly the full phone height so karat chips, weight, and certificate fields stay above the actions.
  const sheetMax = Math.max(320, height - 2);
  // Padding and the gaps around the scroll area sit outside the scroll view.
  // Size from the sheet max, not the rendered height, so a short first layout cannot collapse the form.
  const scrollMax = Math.max(160, sheetMax - headH - footH - pad * 2 - 2);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, backgroundColor: c.overlay, alignItems: 'center' }}
      >
        <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={onClose} accessibilityLabel={t('Close')} />
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: gutter, paddingVertical: 2 }}>
          <View style={[s.sheet, softShadow(c), { maxHeight: sheetMax, flexDirection: 'column', padding: pad }]}>
            <View
              style={{ gap: 4, flexShrink: 0 }}
              onLayout={(e) => {
                const h = Math.round(e.nativeEvent.layout.height);
                if (h > 0 && h !== headH) setHeadH(h);
              }}
            >
              <Text style={s.sheetTitle} accessibilityRole="header">
                {title}
              </Text>
              {subtitle ? <Text style={s.sheetSub}>{subtitle}</Text> : null}
            </View>
            <SheetScroll maxHeight={scrollMax} contentContainerStyle={{ gap: 6, paddingBottom: space.md }}>
              {children}
            </SheetScroll>
            <View
              style={[s.sheetActions, { flexShrink: 0 }, !hasSidebar && onDelete ? s.sheetActionsStack : null]}
              onLayout={(e) => {
                const h = Math.round(e.nativeEvent.layout.height);
                if (h > 0 && h !== footH) setFootH(h);
              }}
            >
              {!hasSidebar && onDelete ? (
                <>
                  <Button label={primaryLabel} onPress={onPrimary} loading={loading} full />
                  <View style={s.sheetActionsRow}>
                    <Button variant="danger" icon="trash-outline" label={t('Delete')} onPress={onDelete} />
                    <Button variant="plain" label={t('Cancel')} onPress={onClose} />
                  </View>
                </>
              ) : (
                <>
                  {onDelete ? (
                    <Button
                      variant="danger"
                      icon="trash-outline"
                      label={t('Delete')}
                      onPress={onDelete}
                      style={{ marginRight: 'auto' }}
                    />
                  ) : null}
                  <Button variant="plain" label={t('Cancel')} onPress={onClose} />
                  <Button label={primaryLabel} onPress={onPrimary} loading={loading} />
                </>
              )}
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = (c: Palette) => ({
  cardTitle: { ...type.bodyStrong, color: c.ink },
  legend: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, rowGap: space.sm, columnGap: space.md },
  legendItem: {
    flexDirection: 'row' as const,
    alignItems: 'flex-start' as const,
    gap: space.xs,
    flexGrow: 1,
    flexBasis: 140,
  },
  legendDot: { width: 10, height: 10, borderRadius: 3, marginTop: 4 },
  legendLabel: { ...type.footnote, color: c.ink2 },
  legendValue: { ...type.subhead, ...tabular, fontWeight: '600' as const, color: c.ink, marginTop: 1 },

  holdTop: {
    flexDirection: 'row' as const,
    alignItems: 'flex-start' as const,
    gap: space.sm,
    padding: space.md,
    paddingBottom: space.sm,
  },
  holdName: { ...type.bodyStrong, color: c.ink },
  holdType: { ...type.footnote, color: c.ink3, marginTop: 2 },
  holdRight: { alignItems: 'flex-end' as const, flexShrink: 0, maxWidth: '46%' as const },
  holdValue: { ...type.bodyStrong, ...tabular, color: c.ink },
  holdGrowth: { ...type.caption, ...tabular, marginTop: 2 },

  stats: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    rowGap: space.sm,
    paddingHorizontal: space.md,
    paddingBottom: space.md,
    paddingTop: space.xxs,
  },
  stat: { flexGrow: 1, flexBasis: 88, minWidth: 0, paddingRight: space.xs },
  statLabel: { ...type.caption, color: c.ink3 },
  statValue: { ...type.subhead, ...tabular, fontWeight: '600' as const, color: c.ink, marginTop: 2 },

  actions: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },

  fieldLabel: { ...type.footnote, fontWeight: '600' as const, color: c.ink2 },
  hint: { ...type.caption, color: c.ink3 },
  preview: { ...type.footnote, ...tabular, color: c.income },
  rowField: { flexGrow: 1, flexBasis: 130 },

  sheet: {
    width: '100%' as const,
    maxWidth: 520,
    backgroundColor: c.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: c.separator,
    padding: space.lg,
    gap: space.xs,
    overflow: 'hidden' as const,
  },
  sheetTitle: { ...type.title3, color: c.ink },
  sheetSub: { ...type.subhead, color: c.ink3 },
  sheetActions: {
    flexDirection: 'row' as const,
    justifyContent: 'flex-end' as const,
    flexWrap: 'wrap' as const,
    gap: space.xs,
    marginTop: 0,
    paddingTop: space.xs,
    backgroundColor: c.surface,
  },
  sheetActionsStack: {
    flexDirection: 'column' as const,
    alignItems: 'stretch' as const,
  },
  sheetActionsRow: {
    flexDirection: 'row' as const,
    justifyContent: 'flex-end' as const,
    flexWrap: 'wrap' as const,
    gap: space.xs,
  },
});
