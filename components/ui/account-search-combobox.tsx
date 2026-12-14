"use client";

import { useState, useEffect, useTransition } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import useDebounce from "@/hooks/useDebounce";
import { searchAccounts } from "@/actions/crm/accounts/search-accounts";
import { getAccountById } from "@/actions/crm/accounts/get-account-by-id";

type Account = { id: string; name: string };

interface AccountSearchComboboxProps {
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
  disabled?: boolean;
  name?: string;
}

const PAGE_SIZE = 50;

export function AccountSearchCombobox({
  value,
  onChange,
  placeholder,
  disabled,
  name,
}: AccountSearchComboboxProps) {
  const t = useTranslations("Common.accountPicker");
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [skip, setSkip] = useState(0);
  const [accumulatedAccounts, setAccumulatedAccounts] = useState<Account[]>([]);
  const [listData, setListData] = useState<{
    accounts: Account[];
    hasMore: boolean;
  } | null>(null);
  const [selectedAccount, setSelectedAccount] = useState<Account | null>(null);
  const [isPending, startTransition] = useTransition();

  const debouncedSearch = useDebounce(search, 300);

  // Reset on search change (adjusting state during render, not in an effect)
  const [prevSearch, setPrevSearch] = useState(debouncedSearch);
  if (debouncedSearch !== prevSearch) {
    setPrevSearch(debouncedSearch);
    setSkip(0);
    setAccumulatedAccounts([]);
    setListData(null);
  }

  const selectedInList = accumulatedAccounts.find((a) => a.id === value);

  // Load list when open
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    startTransition(async () => {
      const data = await searchAccounts({
        search: debouncedSearch,
        skip,
        take: PAGE_SIZE,
      });
      if (cancelled) return;
      setListData(data);
      // Accumulate across pages
      setAccumulatedAccounts((prev) =>
        skip === 0 ? data.accounts : [...prev, ...data.accounts]
      );
    });
    return () => {
      cancelled = true;
    };
  }, [open, debouncedSearch, skip]);

  // Load selected account name if not in list
  useEffect(() => {
    if (!value || selectedInList) return;
    startTransition(async () => {
      // A failed lookup must not take the whole form down
      const account = await getAccountById(value).catch(() => null);
      setSelectedAccount(account);
    });
  }, [value, selectedInList]);

  // Ignore a fetched account that no longer matches the value (e.g. after clearing)
  const displayAccount =
    selectedInList ??
    (selectedAccount?.id === value ? selectedAccount : null);

  const handleSelect = (accountId: string) => {
    onChange(accountId === value ? "" : accountId);
    setOpen(false);
  };

  const isLoading = isPending && skip === 0 && accumulatedAccounts.length === 0;

  return (
    <>
      {name && <input type="hidden" name={name} value={value} />}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="w-full justify-between font-normal"
            disabled={disabled}
            type="button"
          >
            <span className="truncate text-sm">
              {displayAccount?.name ?? (
                <span className="text-muted-foreground">{placeholder ?? t("placeholder")}</span>
              )}
            </span>
            <ChevronsUpDown className="ms-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[300px] p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput
              placeholder={t("search")}
              value={search}
              onValueChange={setSearch}
            />
            <CommandList onWheelCapture={(e) => e.stopPropagation()}>
              {isLoading ? (
                <div className="py-6 text-center text-sm text-muted-foreground">
                  {t("loading")}
                </div>
              ) : (
                <>
                  <CommandEmpty>{t("empty")}</CommandEmpty>
                  <CommandGroup>
                    {accumulatedAccounts.map((account) => (
                      <CommandItem
                        key={account.id}
                        value={account.id}
                        onSelect={handleSelect}
                      >
                        <Check
                          className={cn(
                            "me-2 h-4 w-4",
                            value === account.id ? "opacity-100" : "opacity-0"
                          )}
                        />
                        {account.name}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                  {listData?.hasMore && (
                    <div className="p-1">
                      <Button
                        variant="ghost"
                        className="w-full text-sm"
                        type="button"
                        onClick={() => setSkip((prev) => prev + PAGE_SIZE)}
                        disabled={isPending}
                      >
                        {t("loadMore")}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </>
  );
}
