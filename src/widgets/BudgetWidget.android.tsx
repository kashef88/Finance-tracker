import { Column, Spacer, Text } from '@expo/ui/jetpack-compose';
import { background, fillMaxSize, height, paddingAll } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import { EMPTY_WIDGET_PROPS, type BudgetWidgetProps } from './types';

const BudgetWidget = (props: BudgetWidgetProps, env: WidgetEnvironment) => {
  'widget';
  const dark = env.colorScheme === 'dark';
  const bg = dark ? '#0B0E14' : '#F4F5F7';
  const ink = dark ? '#F3F4F6' : '#111827';
  const muted = dark ? '#9CA3AF' : '#6B7280';
  const red = dark ? '#F87171' : '#DC2626';
  return (
    <Column modifiers={[fillMaxSize(), background(bg), paddingAll(16)]}>
      <Text color={muted} style={{ fontSize: 12, fontWeight: '500' }} maxLines={1}>
        {props.label}
      </Text>
      <Text color={props.negative ? red : ink} style={{ fontSize: 26, fontWeight: 'bold' }} maxLines={1}>
        {props.amount}
      </Text>
      <Spacer modifiers={[height(8)]} />
      {props.detailLine ? (
        <Text color={muted} style={{ fontSize: 12 }} maxLines={1}>
          {props.detailLine}
        </Text>
      ) : null}
      <Text color={ink} style={{ fontSize: 12, fontWeight: '600' }} maxLines={2}>
        {props.nextLine}
      </Text>
    </Column>
  );
};

export default createWidget('BudgetWidget', BudgetWidget, EMPTY_WIDGET_PROPS);
