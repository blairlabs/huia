import type { ReactNode } from "react";
import { Tabs, TabsPanel, TabsList, TabsTab } from "@/components/ui/tabs";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";

type TabDef<TTab extends string> = { value: TTab; label: string; content: ReactNode };

function isTabValue<TTab extends string>(value: string, tabs: TabDef<TTab>[]): value is TTab {
  return tabs.some((tab) => tab.value === value);
}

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
            <TabsTab key={tab.value} value={tab.value}>
              {tab.label}
            </TabsTab>
          ))}
        </TabsList>

        {tabs.map((tab) => (
          <TabsPanel key={tab.value} value={tab.value}>
            {tab.content}
          </TabsPanel>
        ))}
      </Tabs>
    </Stack>
  );
}
