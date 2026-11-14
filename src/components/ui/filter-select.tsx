"use client";

import { Children, isValidElement, type ReactNode } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "cn";

type OptionProps = {
  value: string | number;
  children: ReactNode;
  disabled?: boolean;
};

export function FilterSelectOption({ value, children, disabled }: OptionProps) {
  return (
    <SelectItem
      value={String(value)}
      disabled={disabled}
      className="filter-select-item"
    >
      {children}
      <SelectItemIndicator>
        <Check aria-hidden="true" className="size-4" />
      </SelectItemIndicator>
    </SelectItem>
  );
}

export function FilterSelect({
  id,
  value,
  onValueChange,
  children,
  disabled,
  className,
}: {
  id: string;
  value: string | number;
  onValueChange: (value: string) => void;
  children: ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  const items = Children.toArray(children).flatMap((child) =>
    isValidElement<OptionProps>(child)
      ? [
          {
            value: String(child.props.value),
            label: Children.toArray(child.props.children).join(""),
            disabled: child.props.disabled,
          },
        ]
      : [],
  );
  return (
    <Select
      value={String(value)}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
      items={items}
      disabled={disabled}
    >
      <SelectTrigger id={id} className={cn("filter-select-trigger", className)}>
        <SelectValue />
        <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
      </SelectTrigger>
      <SelectContent
        align="start"
        sideOffset={6}
        className="filter-select-content"
      >
        {children}
      </SelectContent>
    </Select>
  );
}
