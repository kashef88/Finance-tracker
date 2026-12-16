import { Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle, minimumScaleFactor, padding, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import { EMPTY_WIDGET_PROPS, type BudgetWidgetProps } from './types';

const BudgetWidget = (props: BudgetWidgetProps, env: WidgetEnvironment) => {
  'widget';
  const dark = env.colorScheme === 'dark';
  const bg = dark ? '#0B0E14' : '#F4F5F7';
  const ink = dark ? '#F3F4F6' : '#111827';
  const muted = dark ? '#9CA3AF' : '#6B7280';
  const red = dark ? '#F87171' : '#DC2626';
  const medium = env.widgetFamily === 'systemMedium';
  return (
    <VStack
      alignment="leading"
      spacing={4}
      modifiers={[containerBackground(bg, 'widget'), widgetURL(props.url), padding({ all: 2 })]}
    >
      <Text modifiers={[font({ size: 12, weight: 'medium' }), foregroundStyle(muted)]}>{props.label}</Text>
      <Text
        modifiers={[
          font({ size: medium ? 30 : 24, weight: 'bold', design: 'rounded' }),
          foregroundStyle(props.negative ? red : ink),
          minimumScaleFactor(0.5),
        ]}
      >
        {props.amount}
      </Text>
      <Spacer />
      {medium && props.detailLine ? (
        <Text modifiers={[font({ size: 12 }), foregroundStyle(muted)]}>{props.detailLine}</Text>
      ) : null}
      <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(ink), minimumScaleFactor(0.7)]}>
        {props.nextLine}
      </Text>
    </VStack>
  );
};

export default createWidget('BudgetWidget', BudgetWidget, EMPTY_WIDGET_PROPS);
