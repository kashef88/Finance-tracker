import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFinance } from '@/src/context/FinanceContext';
import {
  createDebitAccount,
  createRecurringIncome,
  setBaseCurrency,
  updateAppSetting,
} from '@/src/services/financeService';
import { AccountType } from '@/src/types/finance';
import { Button, Card, ChoiceChips, Field } from '@/src/ui/kit';
import { Palette, radius, space, tabular, type, usePalette, useThemedStyles } from '@/src/ui/theme';
import { useLayout } from '@/src/ui/layout';
import { notify } from '@/src/ui/dialog';
import { t } from '@/src/i18n';

const STARTING_TYPES: { value: AccountType; label: string }[] = [
  { value: 'cash', label: t('Cash wallet') },
  { value: 'checking', label: t('Bank account') },
  { value: 'wallet', label: t('Mobile wallet') },
];

export function OnboardingFlow() {
  const c = usePalette();
  const s = useThemedStyles(styles);
  const insets = useSafeAreaInsets();
  const { gutter } = useLayout();
  const { currencies, settings, refreshAll } = useFinance();

  const [step, setStep] = useState<1 | 2>(1);
  const [busy, setBusy] = useState(false);

  // Step 1: Currency & starting account
  const [accountName, setAccountName] = useState(t('Cash'));
  const [accountType, setAccountType] = useState<AccountType>('cash');
  const [balance, setBalance] = useState('');
  const [createdAccountId, setCreatedAccountId] = useState<string | null>(null);

  // Step 2: Optional monthly salary
  const [salaryTitle, setSalaryTitle] = useState(t('Salary'));
  const [salaryAmount, setSalaryAmount] = useState('');
  const [salaryDay, setSalaryDay] = useState('31');

  const base = settings.base_currency;

  const chooseCurrency = async (code: string) => {
    if (code === base || busy) return;
    setBusy(true);
    try {
      await setBaseCurrency(code);
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not change the currency'), e?.message || t('Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const skipAll = async () => {
    setBusy(true);
    try {
      await updateAppSetting('onboarding_completed', 'true');
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const handleStep1Continue = async () => {
    const cleanName = accountName.trim() || t('Cash');
    const numBalance = Number(balance.replace(/,/g, '')) || 0;
    setBusy(true);
    try {
      const id = await createDebitAccount({
        name: cleanName,
        bank_name: accountType === 'checking' ? cleanName : '',
        account_type: accountType,
        currency_code: base,
        initial_balance: numBalance,
      });
      setCreatedAccountId(id);
      setStep(2);
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const handleStep2Finish = async () => {
    const numAmount = Number(salaryAmount.replace(/,/g, '')) || 0;
    const clampedDay = Math.min(31, Math.max(1, Number(salaryDay) || 31));
    setBusy(true);
    try {
      if (numAmount > 0) {
        await createRecurringIncome({
          title: salaryTitle.trim() || t('Salary'),
          source_category: 'salary',
          amount: numAmount,
          currency_code: base,
          day_of_month: clampedDay,
          target_debit_account_id: createdAccountId,
        });
      }
      await updateAppSetting('onboarding_completed', 'true');
      await refreshAll();
    } catch (e: any) {
      notify(t('Could not save that'), e?.message || t('Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={s.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          s.scroll,
          {
            paddingHorizontal: gutter,
            paddingTop: Math.max(insets.top, space.md) + space.sm,
            paddingBottom: Math.max(insets.bottom, space.md) + space.sm,
          },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={s.wrap}>
          <View style={s.header}>
            <View style={s.badge}>
              <Ionicons name={step === 1 ? 'wallet' : 'cash-outline'} size={26} color={c.tint} />
            </View>
            <Text style={s.stepPill}>{t('Step {a} of 2', { a: step })}</Text>
            <Text style={s.title}>
              {step === 1 ? t('Add your first account') : t('Do you get a monthly salary?')}
            </Text>
            <Text style={s.subtitle}>
              {step === 1
                ? t('Pick your main currency and where your money sits.')
                : t('So we know what is left to spend each month.')}
            </Text>
          </View>

          {step === 1 ? (
            <Card style={s.card}>
              {currencies.length > 1 ? (
                <View style={s.fieldGroup}>
                  <Text style={s.label}>{t('What currency do you use?')}</Text>
                  <ChoiceChips
                    value={base}
                    onChange={chooseCurrency}
                    options={[...currencies]
                      .sort((a, b) => a.code.localeCompare(b.code))
                      .map((cur) => ({ value: cur.code, label: cur.code, sub: t(cur.name) }))}
                  />
                </View>
              ) : null}

              <View style={s.fieldGroup}>
                <Text style={s.label}>{t('Account type')}</Text>
                <ChoiceChips
                  value={accountType}
                  onChange={(v) => {
                    setAccountType(v);
                    if (
                      accountName === t('Cash') ||
                      accountName === t('Bank account') ||
                      accountName === t('Mobile wallet') ||
                      !accountName.trim()
                    ) {
                      const matched = STARTING_TYPES.find((item) => item.value === v);
                      if (matched) setAccountName(v === 'cash' ? t('Cash') : matched.label);
                    }
                  }}
                  options={STARTING_TYPES}
                />
              </View>

              <Field
                label={t('Account name')}
                value={accountName}
                onChangeText={setAccountName}
                placeholder={t('e.g. Cash, CIB Checking')}
              />

              <Field
                label={t('Starting balance ({a})', { a: base })}
                hint={t('Leave blank to start at 0.')}
                keyboardType="decimal-pad"
                value={balance}
                onChangeText={setBalance}
                placeholder="0"
                inputStyle={tabular}
              />

              <View style={s.actions}>
                <Button
                  label={t('Continue')}
                  icon="arrow-forward"
                  size="lg"
                  loading={busy}
                  onPress={handleStep1Continue}
                  full
                />
                <Button
                  variant="secondary"
                  label={t('Skip for now')}
                  disabled={busy}
                  onPress={skipAll}
                  full
                />
                <Text style={s.skipHint}>{t('You can add an account later on Money.')}</Text>
              </View>
            </Card>
          ) : (
            <Card style={s.card}>
              <Field
                label={t('Income name')}
                value={salaryTitle}
                onChangeText={setSalaryTitle}
                placeholder={t('Salary')}
              />

              <Field
                label={t('Monthly amount ({a})', { a: base })}
                hint={t('Leave blank to skip adding a salary.')}
                keyboardType="decimal-pad"
                value={salaryAmount}
                onChangeText={setSalaryAmount}
                placeholder="0"
                inputStyle={tabular}
              />

              <Field
                label={t('Payday')}
                hint={t('Day of the month, from 1 to 31. A short month uses its last day.')}
                keyboardType="number-pad"
                value={salaryDay}
                onChangeText={setSalaryDay}
                placeholder="31"
                inputStyle={tabular}
              />

              <View style={s.actions}>
                <Button
                  label={t('Finish')}
                  icon="checkmark"
                  size="lg"
                  loading={busy}
                  onPress={handleStep2Finish}
                  full
                />
                <Button
                  variant="secondary"
                  label={t('Skip salary')}
                  disabled={busy}
                  onPress={skipAll}
                  full
                />
                <Text style={s.skipHint}>{t('You can add salary later on Money.')}</Text>
              </View>
            </Card>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = (c: Palette) => ({
  screen: { flex: 1, backgroundColor: c.bg },
  scroll: { flexGrow: 1, justifyContent: 'flex-start' as const, alignItems: 'center' as const },
  wrap: { width: '100%' as const, maxWidth: 460, gap: space.md },
  header: { alignItems: 'center' as const, gap: space.xs },
  badge: {
    width: 48,
    height: 48,
    borderRadius: radius.xl,
    backgroundColor: c.tintSoft,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginBottom: space.xs,
  },
  stepPill: {
    ...type.caption,
    fontWeight: '700' as const,
    color: c.tint,
    textTransform: 'uppercase' as const,
    letterSpacing: 0.6,
  },
  title: { ...type.title1, color: c.ink, textAlign: 'center' as const },
  subtitle: { ...type.subhead, color: c.ink2, textAlign: 'center' as const, maxWidth: 360 },
  card: { gap: space.md },
  fieldGroup: { gap: 6 },
  label: { ...type.footnote, fontWeight: '600' as const, color: c.ink2 },
  actions: { gap: space.xs, marginTop: space.xs },
  skipHint: { ...type.footnote, color: c.ink3, textAlign: 'center' as const },
});
