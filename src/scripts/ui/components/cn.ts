// The components in the folders here are copies from shadcn-svelte (https://shadcn-svelte.com, MIT license, see
// src/licenses/), which wrap the ones of bits-ui. They belong to the app and can be changed, e.g. their icons are ours.
import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

/** Joins classes. Of two Tailwind classes for the same property, only the last one stays. */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs))

export type WithoutChild<T> = T extends { child?: any } ? Omit<T, "child"> : T
export type WithoutChildren<T> = T extends { children?: any } ? Omit<T, "children"> : T
export type WithoutChildrenOrChild<T> = WithoutChildren<WithoutChild<T>>
export type WithElementRef<T, U extends HTMLElement = HTMLElement> = T & { ref?: U | null }
