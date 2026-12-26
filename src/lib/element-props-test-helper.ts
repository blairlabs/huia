import { isValidElement } from "react";
import type { JSXElementConstructor, ReactNode } from "react";
import { shouldNeverHappen } from "@/shared/defects";

/** The props of the first `type` element in a component's output, without rendering its children. */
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

/** `findProps`, failing the test when the output has no `type` element. */
export function requireProps<P>(node: ReactNode, type: JSXElementConstructor<P>): P {
  return findProps(node, type) ?? shouldNeverHappen(`Expected a ${type.name}`);
}
