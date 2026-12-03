import { select, text, confirm, isCancel } from "@clack/prompts";
import type { Option as ClackOption } from "@clack/prompts";
import type { CancellationToken } from "../utils/cancellation.js";
import { isCancellationError } from "../utils/cancellation.js";
import type { HumanOutput } from "../output/human.js";

/** Represents a menu item. */
export interface MenuItem<T = string> {
  /** Display label. */
  label: string;
  /** Item value. */
  value: T;
  /** Optional description/hint. */
  hint?: string;
  /** Whether this item is disabled. */
  disabled?: boolean;
}

/** Options for the select prompt. */
export interface SelectPromptOptions<T = string> {
  /** Prompt message. */
  message: string;
  /** Menu items. */
  items: MenuItem<T>[];
  /** Initial value. */
  initialValue?: T;
}

/** Options for the text prompt. */
export interface TextPromptOptions {
  /** Prompt message. */
  message: string;
  /** Placeholder text. */
  placeholder?: string;
  /** Default value. */
  defaultValue?: string;
  /** Validation function. */
  validate?: (value: string) => string | undefined;
}

/** Options for the confirm prompt. */
export interface ConfirmPromptOptions {
  /** Prompt message. */
  message: string;
  /** Initial value. */
  initialValue?: boolean;
}

/** Result of a prompt that can be cancelled. */
export type PromptResult<T> = T | symbol;

/** Symbol returned when user cancels a prompt. */
export const CANCELLED = Symbol("cancelled");

/**
 * Prompts the user to select from a list of options.
 * Returns CANCELLED if the user cancels (Ctrl+C or Escape).
 */
export async function promptSelect<T>(
  options: SelectPromptOptions<T>,
  _output: HumanOutput,
  cancellationToken?: CancellationToken,
): Promise<PromptResult<T>> {
  const { message, items, initialValue } = options;

  // Check for cancellation before prompting
  cancellationToken?.throwIfCancelled();

  const clackItems = items.map((item) => {
    const opt: { value: T; label: string; hint?: string; disabled?: boolean } = {
      value: item.value,
      label: item.label,
    };
    if (item.hint !== undefined) opt.hint = item.hint;
    if (item.disabled !== undefined) opt.disabled = item.disabled;
    return opt as ClackOption<T>;
  });

  try {
    const selectOptions: { message: string; options: ClackOption<T>[]; initialValue?: T } = {
      message,
      options: clackItems,
    };
    if (initialValue !== undefined) selectOptions.initialValue = initialValue;

    const result = await select<T>(selectOptions);

    if (isCancel(result)) {
      return CANCELLED;
    }
    return result;
  } catch (error) {
    if (isCancellationError(error)) {
      return CANCELLED;
    }
    throw error;
  }
}

/**
 * Prompts the user for text input.
 * Returns CANCELLED if the user cancels.
 */
export async function promptText(
  options: TextPromptOptions,
  _output: HumanOutput,
  cancellationToken?: CancellationToken,
): Promise<PromptResult<string>> {
  const { message, placeholder, defaultValue, validate } = options;

  cancellationToken?.throwIfCancelled();

  try {
    const textOptions = {
      message,
      placeholder: placeholder ?? "",
      defaultValue: defaultValue ?? "",
      ...(validate !== undefined
        ? {
            validate: (value: string | undefined) => {
              const error = validate(value ?? "");
              return error ? error : undefined;
            },
          }
        : {}),
    };

    const result = await text(textOptions);

    if (isCancel(result)) {
      return CANCELLED;
    }
    return result;
  } catch (error) {
    if (isCancellationError(error)) {
      return CANCELLED;
    }
    throw error;
  }
}

/**
 * Prompts the user for confirmation (yes/no).
 * Returns CANCELLED if the user cancels.
 */
export async function promptConfirm(
  options: ConfirmPromptOptions,
  _output: HumanOutput,
  cancellationToken?: CancellationToken,
): Promise<PromptResult<boolean>> {
  const { message, initialValue = false } = options;

  cancellationToken?.throwIfCancelled();

  try {
    const result = await confirm({
      message,
      initialValue,
    });

    if (isCancel(result)) {
      return CANCELLED;
    }
    return result;
  } catch (error) {
    if (isCancellationError(error)) {
      return CANCELLED;
    }
    throw error;
  }
}

/**
 * Checks if a prompt result is a cancellation.
 */
export function isCancelled<T>(result: PromptResult<T>): boolean {
  return result === CANCELLED;
}

/**
 * Handles a cancelled prompt result by throwing a cancellation error.
 */
export function handleCancellation<T>(result: PromptResult<T>): T {
  if (isCancelled(result)) {
    const error = new Error("Operation cancelled") as Error & { code: string };
    error.name = "CancellationError";
    error.code = "ERR_CANCELLED";
    throw error;
  }
  return result as T;
}
