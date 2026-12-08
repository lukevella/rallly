"use client";

import { Autocomplete as AutocompletePrimitive } from "@base-ui/react";
import type * as React from "react";
import { Input } from "./input";

/**
 * A text field that suggests values but accepts any. Its popup is made of the
 * combobox's parts: `ComboboxContent`, `ComboboxList` and `ComboboxItem`.
 */
const Autocomplete = AutocompletePrimitive.Root;

function AutocompleteInput(
  props: Omit<AutocompletePrimitive.Input.Props, "render"> & {
    ref?: React.Ref<HTMLInputElement>;
  },
) {
  return <AutocompletePrimitive.Input render={<Input />} {...props} />;
}

export { Autocomplete, AutocompleteInput };
