import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import {
  computeTextareaAdaptiveHeight,
  DEFAULT_TEXTAREA_MAX_ROWS,
  DEFAULT_TEXTAREA_MIN_ROWS,
} from '../../lib/textarea-auto-grow';
import { TextareaScrollIndicator } from './textarea-scroll-indicator';

export type FormFieldLabelTone = 'default' | 'thin';

const FormFieldLabelToneContext = createContext<FormFieldLabelTone>('default');
const FormFieldHideHintsContext = createContext<boolean>(true);

export function FormFieldStyleProvider({
  labelTone = 'default',
  hideHints = true,
  children,
}: {
  labelTone?: FormFieldLabelTone;
  hideHints?: boolean;
  children: ReactNode;
}) {
  return (
    <FormFieldLabelToneContext.Provider value={labelTone}>
      <FormFieldHideHintsContext.Provider value={hideHints}>
        {children}
      </FormFieldHideHintsContext.Provider>
    </FormFieldLabelToneContext.Provider>
  );
}

interface FieldWrapperProps {
  id: string;
  label: string;
  labelAction?: ReactNode;
  labelTone?: FormFieldLabelTone;
  /** @deprecated Hints are intentionally suppressed across all form fields. */
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
}

export function FormField({
  id,
  label,
  labelAction,
  labelTone,
  error,
  required,
  children,
}: FieldWrapperProps) {
  const inheritedTone = useContext(FormFieldLabelToneContext);
  useContext(FormFieldHideHintsContext);
  const resolvedTone = labelTone ?? inheritedTone;
  const labelClassName =
    resolvedTone === 'thin'
      ? 'block text-xs font-light tracking-[0.01em] text-[var(--text-muted)]'
      : 'block text-sm font-medium text-[var(--text)]';

  const labelNode = (
    <label htmlFor={id} className={labelClassName}>
      {label}
      {required && (
        <span className="text-[var(--danger)] ml-1 font-normal" aria-hidden="true">
          *
        </span>
      )}
    </label>
  );

  return (
    <div className="space-y-1.5">
      {labelAction ? (
        <div className="flex items-center justify-between gap-3">
          {labelNode}
          {labelAction}
        </div>
      ) : (
        labelNode
      )}
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-[var(--danger)] font-medium">
          {error}
        </p>
      )}
    </div>
  );
}

const controlBaseClasses =
  'rounded-[var(--radius-md)] border bg-[var(--surface)] text-[13px] md:text-sm text-[var(--text)] placeholder:font-normal placeholder:text-[var(--text-subtle)] outline-none focus:outline-none focus-visible:outline-none transition-colors duration-150 disabled:opacity-55 disabled:cursor-not-allowed';

function withControlWidth(className: string): string {
  return /\bw-/.test(className) ? '' : 'w-full';
}

function withControlHeight(className: string, defaultHeight = 'h-11'): string {
  return /\b(?:[a-z]+:)?(?:min-)?h-\S+/.test(className) ? '' : defaultHeight;
}

function getControlBorderClass(hasError?: boolean): string {
  return hasError
    ? 'border-[var(--danger)] focus:border-[var(--danger)] focus-visible:border-[var(--danger)]'
    : 'border-[var(--border)] hover:border-[var(--border-strong)] focus:border-[var(--border-strong)] focus-visible:border-[var(--border-strong)]';
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { hasError = false, className = '', ...props },
  ref
) {
  const isNumberInput = props.type === 'number';
  const numericAlignClass =
    isNumberInput && !/\btext-(left|center|right)\b/.test(className)
      ? 'text-center tabular-nums'
      : '';
  const numericSpinnerResetClass = isNumberInput
    ? '[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none'
    : '';

  return (
    <input
      ref={ref}
      aria-invalid={hasError || undefined}
      className={`${withControlWidth(className)} ${withControlHeight(className)} ${controlBaseClasses} px-3.5 py-0 ${numericAlignClass} ${numericSpinnerResetClass} ${getControlBorderClass(hasError)} ${className}`}
      {...props}
    />
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
  autoGrowMaxRows?: number;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  {
    hasError = false,
    autoGrowMaxRows = DEFAULT_TEXTAREA_MAX_ROWS,
    className = '',
    rows = DEFAULT_TEXTAREA_MIN_ROWS,
    onFocus,
    onBlur,
    onInput,
    ...props
  },
  ref
) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const [isFocused, setIsFocused] = useState(false);
  const [isScrollable, setIsScrollable] = useState(false);

  const minRows = Math.max(DEFAULT_TEXTAREA_MIN_ROWS, rows);
  const maxRows = Math.max(minRows, autoGrowMaxRows);

  const setMergedRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      internalRef.current = node;
      if (typeof ref === 'function') {
        ref(node);
      } else if (ref) {
        ref.current = node;
      }
    },
    [ref]
  );

  const syncHeight = useCallback(() => {
    const el = internalRef.current;
    if (!el) return;

    const computed = window.getComputedStyle(el);
    const lineHeight = parseFloat(computed.lineHeight) || 22;
    const paddingY =
      (parseFloat(computed.paddingTop) || 0) + (parseFloat(computed.paddingBottom) || 0);
    const borderY =
      (parseFloat(computed.borderTopWidth) || 0) + (parseFloat(computed.borderBottomWidth) || 0);

    el.style.height = 'auto';
    const next = computeTextareaAdaptiveHeight({
      valueLength: el.value.length,
      scrollHeight: el.scrollHeight,
      lineHeight,
      paddingY,
      borderY,
      minRows,
      maxRows,
    });

    el.style.height = `${next.height}px`;
    el.style.overflowY = next.overflowY;
  }, [maxRows, minRows]);

  useLayoutEffect(() => {
    syncHeight();
  }, [syncHeight, props.value, props.defaultValue]);

  useEffect(() => {
    const handleResize = () => syncHeight();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [syncHeight]);

  return (
    <div className="relative w-full">
      <textarea
        ref={setMergedRef}
        rows={minRows}
        aria-invalid={hasError || undefined}
        onFocus={(e) => {
          setIsFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setIsFocused(false);
          onBlur?.(e);
        }}
        onInput={(e) => {
          syncHeight();
          onInput?.(e);
        }}
        className={`block w-full ${controlBaseClasses} pl-3.5 ${
          isScrollable ? 'pr-4' : 'pr-3.5'
        } py-2.5 app-scroll-region leading-[22px] resize-none ${getControlBorderClass(
          hasError
        )} ${className}`}
        {...props}
      />
      <TextareaScrollIndicator
        targetRef={internalRef}
        value={props.value ?? props.defaultValue}
        isFocused={isFocused}
        topInsetClass="top-1.5"
        bottomInsetClass="bottom-1.5"
        rightInsetClass="right-[1px]"
        minThumbHeight={16}
        edgeInset={1}
        onScrollableChange={setIsScrollable}
      />
    </div>
  );
});

export { Select, type SelectOptionItem, type SelectProps } from './select';
export { PhoneInput, type PhoneInputProps, type PhoneValueFormat } from './phone-input';
export { CurrencyInput, type CurrencyInputProps } from './currency-input';
export { DimensionInput, type DimensionInputProps } from './dimension-input';
export { ImageUrlInput, type ImageUrlInputProps } from './image-url-input';
export { Calendar, type CalendarProps, type DateRangeValue } from './calendar';
export { DatePicker, type DatePickerProps } from './date-picker';
export { PopupMenu, type PopupMenuItem, type PopupMenuProps } from './popup-menu';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
  /** @deprecated Hint descriptions on form inputs are intentionally suppressed. */
  description?: string;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, id, className = '', ...props },
  ref
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <label
      htmlFor={inputId}
      className={`flex items-start gap-3 min-h-11 py-1.5 cursor-pointer select-none ${className}`}
    >
      <input
        ref={ref}
        id={inputId}
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-strong)] accent-[var(--accent)] cursor-pointer"
        {...props}
      />
      <span className="block text-[13px] md:text-sm font-medium text-[var(--text)] leading-snug">
        {label}
      </span>
    </label>
  );
});
