"use client";

import { useState } from "react";
import { Button, Tabs, Dropdown, FormField, TextInput, SelectInput, Textarea, Checkbox } from "@devdigest/ui";
import { Group } from "../Group";
import { s } from "../../styles";
import { MODEL_OPTIONS } from "../../constants";

interface InteractiveGroupsProps {
  onOpenDrawer: () => void;
  onOpenModal: () => void;
}

/** Controlled form controls, tabs, a dropdown and the overlay triggers. */
export function InteractiveGroups({ onOpenDrawer, onOpenModal }: InteractiveGroupsProps) {
  const [check, setCheck] = useState(true);
  const [tab, setTab] = useState("a");
  const [text, setText] = useState("");
  const [sel, setSel] = useState("gpt-4.1");

  return (
    <>
      <Group title="Form controls (real, controlled)">
        <div style={s.w280}>
          <FormField label="API key" hint="Stored locally." required>
            <TextInput value={text} onChange={setText} mono placeholder="sk-…" />
          </FormField>
        </div>
        <div style={s.w220}>
          <FormField label="Model">
            <SelectInput value={sel} onChange={setSel} options={[...MODEL_OPTIONS]} />
          </FormField>
        </div>
        <div style={s.w280}>
          <FormField label="Notes">
            <Textarea value={text} onChange={setText} placeholder="Free text…" rows={3} />
          </FormField>
        </div>
        <Checkbox checked={check} onChange={setCheck} label="On new PR" />
      </Group>

      <Group title="Tabs / Dropdown / Overlays">
        <div style={s.w360}>
          <Tabs
            value={tab}
            onChange={setTab}
            pad="0"
            tabs={[
              { key: "a", label: "Config", icon: "Settings" },
              { key: "b", label: "Skills", icon: "Sparkles", count: 3 },
              { key: "c", label: "Evals", icon: "FlaskConical" },
            ]}
          />
        </div>
        <Dropdown
          trigger={<Button kind="secondary" iconRight="ChevronDown">Menu</Button>}
          items={[
            { label: "Run all", icon: "Play" },
            { divider: true },
            { label: "Configure…", icon: "Settings", muted: true },
          ]}
        />
        <Button kind="ghost" onClick={onOpenDrawer}>
          Open Drawer
        </Button>
        <Button kind="ghost" onClick={onOpenModal}>
          Open Modal
        </Button>
      </Group>
    </>
  );
}
