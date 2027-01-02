import type { Component } from "svelte"
import type { Row } from "../../../model/rows"
import type { InputProps } from "./input"
import Buttons from "./Buttons.svelte"
import Choice from "./Choice.svelte"
import Color from "./Color.svelte"
import DefaultColor from "./DefaultColor.svelte"
import DefaultNumber from "./DefaultNumber.svelte"
import DefaultSwitch from "./DefaultSwitch.svelte"
import Formula from "./Formula.svelte"
import HeaderRow from "./HeaderRow.svelte"
import ImportedOptions from "./ImportedOptions.svelte"
import Info from "./Info.svelte"
import Name from "./Name.svelte"
import Number from "./Number.svelte"
import PinLabels from "./PinLabels.svelte"
import Switch from "./Switch.svelte"
import SymbolTextRow from "./SymbolTextRow.svelte"
import TextArea from "./TextArea.svelte"

/** Which input belongs to which type of row. A new type only needs an entry here. */
export const INPUTS: { [Type in Row<any>["type"]]: Component<InputProps<Type>> } = {
	header: HeaderRow,
	info: Info,
	switch: Switch,
	defaultSwitch: DefaultSwitch,
	choice: Choice,
	buttons: Buttons,
	number: Number,
	defaultNumber: DefaultNumber,
	color: Color,
	defaultColor: DefaultColor,
	formula: Formula,
	name: Name,
	textArea: TextArea,
	symbolText: SymbolTextRow,
	pinLabels: PinLabels,
	importedOptions: ImportedOptions,
}
