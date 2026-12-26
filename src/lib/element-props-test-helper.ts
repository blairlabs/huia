import { isValidElement } from "react";
import type { JSXElementConstructor, ReactNode } from "react";
import { shouldNeverHappen } from "@/shared/defects";

/** Finds the props of the first `type` element in a component's output, without rendering its children. */
export function findProps<P>(node: ReactNode, type: JSXElementConstructor<P>): P | undefined {
  if (Array.isArray(node)) {
    const siblings: readonly ReactNode[] = node;

    for (const child of siblings) {
      const props = findProps(child, type);

      if (props) return props;
    }

    return undefined;
  }

  if (isValidElement<P>(node) && node.type === type) return node.props;

  return isValidElement<{ children?: ReactNode }>(node)
    ? findProps(node.props.children, type)
    : undefined;
}

/**
 * Returns what `findProps` finds, failing the test when the output has no `type` element.
 *
 * @throws {Error} A defect naming `type` when the output has no such element.
 */
export function requireProps<P>(node: ReactNode, type: JSXElementConstructor<P>): P {
  return findProps(node, type) ?? shouldNeverHappen(`Expected a ${type.name}`);
}
