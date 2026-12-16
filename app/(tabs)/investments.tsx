import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useFinance } from '@/src/context/FinanceContext';
import {
  collectInvestmentYield,
  createInvestment,
  deleteInvestment,
  updateGoldAndMarketPrices,
  updateInvestment,
  updateInvestmentValuation,
} from '@/src/services/financeService';
import {
  InvestmentAssetType,
  InvestmentComputed,
  InvestmentMetadata,
} from '@/src/types/finance';
import { addMonthsYMD, formatCurrency, formatDateShort, todayYMD } from '@/src/utils/format';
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
  NoteBadge,
  NoteHero,
  NoteStat,
  Screen,
  Section,
  StackBar,
} from '@/src/ui/kit';
import {
  MoneyKind,
  Palette,
  kindColors,
  noteArt,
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
import { t } from '@/src/i18n';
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

export default function InvestmentsPortfolioScreen() {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const { investments, debitAccounts, installmentPlans, settings, refreshAll } = useFinance();
  const base = settings.base_currency;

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
  const [cdBank, setCdBank] = useState('NBE');
  const [cdRate, setCdRate] = useState('27');
  const [cdMonths, setCdMonths] = useState('12');
  const [goldKarat, setGoldKarat] = useState<'24K' | '21K' | '18K'>('24K');
  const [goldGrams, setGoldGrams] = useState('');
  const [stockTicker, setStockTicker] = useState('');
  const [stockUnits, setStockUnits] = useState('');
  const [linkedLoanId, setLinkedLoanId] = useState<string | null>(null);

  const totalCost = investments.reduce((acc, i) => acc + i.principal_cost, 0);
  const totalValuation = investments.reduce((acc, i) => acc + i.current_valuation, 0);
  const totalGain = totalValuation - totalCost;
  const totalGainPct = totalCost > 0 ? Number(((totalGain / totalCost) * 100).toFixed(2)) : 0;

  const byType = ASSET_TYPES.map((t) => {
    const items = investments.filter((i) => i.asset_type === t);
    return {
      type: t,
      count: items.length,
      value: items.reduce((a, b) => a + b.current_valuation, 0),
      color: kindColors(c, ASSET_META[t].kind).fg,
    };
  });

  const filteredInvestments = investments.filter((inv) =>
    filterType === 'all' ? true : inv.asset_type === filterType
  );

  const filterOptions: { value: Filter; label: string; count?: number }[] = [
    { value: 'all', label: t('All'), count: investments.length },
    ...byType.map((t) => ({ value: t.type as Filter, label: ASSET_META[t.type].plural, count: t.count })),
  ];

  const standalonePlans = installmentPlans.filter((p) => p.source_type === 'standalone');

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
    setCdRate(String(inv.metadata.interest_rate_annual ?? '20'));
    setCdMonths('12');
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
      t('This removes this holding from your portfolio.'),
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
      const rate = Number(cdRate) || 20;
      const monthlyYield = Number(((cost * (rate / 100)) / 12).toFixed(2));
      metadata.bank_name = cdBank.trim();
      metadata.interest_rate_annual = rate;
      metadata.payout_frequency = 'monthly';
      metadata.start_date = todayYMD();
      metadata.maturity_date = addMonthsYMD(todayYMD(), Number(cdMonths) || 12);
      metadata.expected_monthly_yield = monthlyYield;
      metadata.linked_debit_account_id = debitAccounts[0]?.id || null;
      currentVal = cost;
    } else if (assetType === 'gold') {
      const grams = Number(goldGrams) || 0;
      const pricePerGram =
        goldKarat === '21K' ? settings.gold_21k_price_base : settings.gold_24k_price_base;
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

    setBusy('create');
    try {
      if (editingFullInv) {
        await updateInvestment(editingFullInv.id, {
          name: invName,
          principal_cost: cost,
          current_valuation: currentVal,
          metadata: { ...editingFullInv.metadata, ...metadata },
        });
      } else {
        await createInvestment({
          name: invName,
          asset_type: assetType,
          currency_code: base,
          principal_cost: cost,
          current_valuation: currentVal,
          metadata,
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
    const destId = inv.metadata.linked_debit_account_id || debitAccounts[0]?.id;
    const dest = debitAccounts.find((a) => a.id === destId);
    if (!destId) {
      notify(t('Add a bank or cash account first'), t('Payouts go into your bank or cash account.'));
      return;
    }
    const yieldAmt = inv.metadata.expected_monthly_yield || 0;
    if (yieldAmt <= 0) return;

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

  const addButton = (
    <Button size="sm" icon="add" label={t('Add')} onPress={openAddInvestment} accessibilityLabel={t('Add savings, gold or property')} />
  );

  return (
    <Screen onRefresh={refreshAll}>
      <NoteHero
        bg={noteArt.savings}
        label={t('Worth today')}
        value={formatCurrency(totalValuation, base)}
        badge={
          <Pressable
            onPress={openGoldUpdater}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={t('Update today’s gold price')}
            style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
          >
            <NoteBadge
              icon="pencil"
              label={t('24K gold {a}/g', { a: formatCurrency(settings.gold_24k_price_base, base) })}
            />
          </Pressable>
        }
      >
        <NoteStat label={t('Put in')} value={formatCurrency(totalCost, base, true)} />
        <NoteStat
          label={totalCost > 0 ? t('Growth · {a}{b}%', { a: totalGain >= 0 ? '+' : '', b: totalGainPct }) : t('Growth')}
          value={signed(totalGain, base, true)}
        />
      </NoteHero>

      {totalValuation > 0 ? (
        <Card>
          <Text style={s.cardTitle}>{t('How it’s split')}</Text>
          <View style={{ marginTop: space.sm, marginBottom: space.md }}>
            <StackBar
              height={10}
              total={totalValuation}
              parts={byType.map((t) => ({ value: t.value, color: t.color }))}
            />
          </View>
          <View style={s.legend}>
            {byType
              .filter((t) => t.value > 0)
              .map((t) => (
                <View key={t.type} style={s.legendItem}>
                  <View style={[s.legendDot, { backgroundColor: t.color }]} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.legendLabel} numberOfLines={1}>
                      {ASSET_META[t.type].plural}
                    </Text>
                    <Text style={s.legendValue} numberOfLines={1}>
                      {Math.round((t.value / totalValuation) * 100)}% · {formatCurrency(t.value, base, true)}
                    </Text>
                  </View>
                </View>
              ))}
          </View>
        </Card>
      ) : null}

      <GoalsSection />

      <Section
        title={t('Your holdings')}
        detail={investments.length ? (investments.length === 1 ? t('1 item') : t('{a} items', { a: investments.length })) : undefined}
        action={investments.length ? addButton : undefined}
      >
        {investments.length === 0 ? (
          <Card padded={false}>
            <EmptyState
              icon="wallet-outline"
              title={t('Nothing saved here yet')}
              body={t('Add a bank certificate, gold, a fund or property to see what it’s worth.')}
              action={<Button icon="add" label={t('Add an item')} onPress={openAddInvestment} />}
            />
          </Card>
        ) : (
          <>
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
                  />
                ))}
              </Grid>
            )}
          </>
        )}
      </Section>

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
        title={editingFullInv ? t('Edit holding') : t('Add savings, gold or property')}
        primaryLabel={editingFullInv ? t('Save changes') : t('Save item')}
        onPrimary={handleCreateInvestment}
        onDelete={editingFullInv ? handleDeleteInvestment : undefined}
        loading={busy === 'create'}
      >
        {!editingFullInv ? (
          <View style={{ gap: 6 }}>
            <Text style={s.fieldLabel}>{t('Type')}</Text>
            <ChoiceChips
              value={assetType}
              onChange={setAssetType}
              options={ASSET_TYPES.map((t) => ({ value: t, label: ASSET_META[t].label }))}
            />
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
            hint={assetType === 'gold' ? t('Leave empty to use today’s price') : undefined}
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

        {assetType === 'cd_tbill' ? (
          <>
            <Field label={t('Bank')} value={cdBank} onChangeText={setCdBank} />
            <FieldRow>
              <Field
                style={s.rowField}
                label={t('Yearly return (%)')}
                keyboardType="decimal-pad"
                inputStyle={tabular}
                value={cdRate}
                onChangeText={setCdRate}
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
            {Number(invPrincipal) > 0 ? (
              <Text style={s.preview}>
                Pays about{' '}
                {formatCurrency(
                  Number((((Number(invPrincipal) || 0) * ((Number(cdRate) || 20) / 100)) / 12).toFixed(2)),
                  base
                )}{' '}
                a month{debitAccounts[0] ? ` into ${debitAccounts[0].name}` : ''}.
              </Text>
            ) : null}
          </>
        ) : null}

        {assetType === 'gold' ? (
          <>
            <View style={{ gap: 6 }}>
              <Text style={s.fieldLabel}>{t('Karat')}</Text>
              <ChoiceChips
                value={goldKarat}
                onChange={setGoldKarat}
                options={[
                  { value: '24K', label: '24K', sub: `${formatCurrency(settings.gold_24k_price_base, base)}/g` },
                  { value: '21K', label: '21K', sub: `${formatCurrency(settings.gold_21k_price_base, base)}/g` },
                ]}
              />
            </View>
            <Field
              label={t('Weight (grams)')}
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
    </Screen>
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
}: {
  inv: InvestmentComputed;
  payoutBusy: boolean;
  onPayout: () => void;
  onUpdate: () => void;
  onEdit: () => void;
}) {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const meta = ASSET_META[inv.asset_type];
  const m = inv.metadata;
  const code = inv.currency_code;
  const up = inv.unrealized_pnl >= 0;
  const monthly = m.expected_monthly_yield || 0;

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
      { label: t('Pays monthly'), value: formatCurrency(monthly, code) },
      { label: t('Ends'), value: m.maturity_date ? formatDateShort(m.maturity_date) : '—' },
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
        {inv.asset_type === 'cd_tbill' && monthly > 0 ? (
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
  const { gutter } = useLayout();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, backgroundColor: c.overlay }}
      >
        <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={onClose} accessibilityLabel={t('Close')} />
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'center',
            alignItems: 'center',
            padding: gutter,
            paddingVertical: space.xl,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[s.sheet, softShadow(c)]}>
            <View style={{ gap: 4 }}>
              <Text style={s.sheetTitle} accessibilityRole="header">
                {title}
              </Text>
              {subtitle ? <Text style={s.sheetSub}>{subtitle}</Text> : null}
            </View>
            {children}
            <View style={s.sheetActions}>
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
            </View>
          </View>
        </ScrollView>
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
    gap: space.md,
  },
  sheetTitle: { ...type.title3, color: c.ink },
  sheetSub: { ...type.subhead, color: c.ink3 },
  sheetActions: {
    flexDirection: 'row' as const,
    justifyContent: 'flex-end' as const,
    flexWrap: 'wrap' as const,
    gap: space.xs,
    marginTop: space.xs,
  },
});
