import type { ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";

type TabDef<TTab extends string> = { value: TTab; label: string; content: ReactNode };

function isTabValue<TTab extends string>(value: string, tabs: TabDef<TTab>[]): value is TTab {
  return tabs.some((tab) => tab.value === value);
}

/**
 * Shared "Settings" page shell with tabbed navigation. The `general` tab is the
 * default and is represented as `undefined` in the URL search params; callers
 * supply `onTabChange` to persist the selection however their route requires.
 */
export function SettingsTabs<TTab extends string>({
  selectedTab,
  tabs,
  onTabChange,
}: {
  selectedTab: TTab;
  tabs: TabDef<TTab>[];
  onTabChange: (tab: TTab) => void;
}) {
  return (
    <Stack gap={6}>
      <Text variant="title">Settings</Text>

      <Tabs
        value={selectedTab}
        onValueChange={(value) => {
          if (isTabValue(value, tabs)) onTabChange(value);
        }}
        className="gap-6"
      >
        <TabsList className="w-full justify-start overflow-x-auto">
          {tabs.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>

        {tabs.map((tab) => (
          <TabsContent key={tab.value} value={tab.value}>
            {tab.content}
          </TabsContent>
        ))}
      </Tabs>
    </Stack>
  );
}
