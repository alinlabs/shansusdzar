export interface TextareaAdaptiveHeightInput {
  valueLength: number;
  scrollHeight: number;
  lineHeight: number;
  paddingY: number;
  borderY: number;
  minRows?: number;
  maxRows?: number;
}

export interface TextareaAdaptiveHeightResult {
  height: number;
  minHeight: number;
  maxHeight: number;
  overflowY: 'hidden' | 'auto';
}

export const DEFAULT_TEXTAREA_MIN_ROWS = 1;
export const DEFAULT_TEXTAREA_MAX_ROWS = 3;

export function computeTextareaAdaptiveHeight({
  valueLength,
  scrollHeight,
  lineHeight,
  paddingY,
  borderY,
  minRows = DEFAULT_TEXTAREA_MIN_ROWS,
  maxRows = DEFAULT_TEXTAREA_MAX_ROWS,
}: TextareaAdaptiveHeightInput): TextareaAdaptiveHeightResult {
  const safeLineHeight = Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 22;
  const safePaddingY = Number.isFinite(paddingY) && paddingY >= 0 ? paddingY : 20;
  const safeBorderY = Number.isFinite(borderY) && borderY >= 0 ? borderY : 2;
  const resolvedMinRows = Math.max(1, Math.round(minRows));
  const resolvedMaxRows = Math.max(resolvedMinRows, Math.round(maxRows));

  const minHeight = Math.ceil(safeLineHeight * resolvedMinRows + safePaddingY + safeBorderY);
  const maxHeight = Math.ceil(safeLineHeight * resolvedMaxRows + safePaddingY + safeBorderY);

  if (valueLength <= 0) {
    return {
      height: minHeight,
      minHeight,
      maxHeight,
      overflowY: 'hidden',
    };
  }

  const safeScrollHeight = Number.isFinite(scrollHeight) ? scrollHeight : minHeight;
  if (safeScrollHeight > maxHeight) {
    return {
      height: maxHeight,
      minHeight,
      maxHeight,
      overflowY: 'auto',
    };
  }

  return {
    height: Math.max(minHeight, Math.ceil(safeScrollHeight)),
    minHeight,
    maxHeight,
    overflowY: 'hidden',
  };
}
