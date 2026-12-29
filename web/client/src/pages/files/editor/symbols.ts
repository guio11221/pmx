import { ensureSyntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";

export interface CodeSymbol {
  name: string;
  line: number;
  kind: string;
}

/** O que conta como um lugar do arquivo, pelo nome que cada linguagem dá, e em qual nó de dentro fica o nome. */
const PLACES: Record<string, string> = {
  FunctionDeclaration: "função", ClassDeclaration: "classe", InterfaceDeclaration: "interface", TypeAliasDeclaration: "tipo", EnumDeclaration: "enum", NamespaceDeclaration: "namespace", MethodDeclaration: "método",
  FunctionDefinition: "função", ClassDefinition: "classe", TraitDeclaration: "trait",
};
const NAMES = new Set(["VariableDefinition", "TypeDefinition", "PropertyDefinition", "PrivatePropertyDefinition", "VariableName", "Name"]);
const HEADING = /^(ATX|Setext)Heading(\d)$/;
const MAX_NAME = 120;
const PARSE_MS = 300;

/** As funções, classes, seções e regras de um arquivo, na ordem em que aparecem. */
export function symbolsOf(state: EditorState): CodeSymbol[] {
  const found: CodeSymbol[] = [];
  const text = (from: number, to: number) => state.doc.sliceString(from, Math.min(to, from + MAX_NAME)).split("\n")[0]!.trim();
  const add = (kind: string, name: string, at: number) => { if (name) found.push({ kind, name, line: state.doc.lineAt(at).number }); };
  // Um nome dentro de uma função não interessa a quem procura por onde ir.
  let inside = 0;
  ensureSyntaxTree(state, state.doc.length, PARSE_MS)?.iterate({
    enter: ({ name, node, from, to }) => {
      const kind = PLACES[name];
      const heading = HEADING.exec(name);
      if (heading) add(`título ${heading[2]}`, text(from, to).replace(/^#+\s*/, ""), from);
      else if (name === "RuleSet") add("regra", text(from, to).replace(/\s*\{.*$/, ""), from);
      else if (kind) {
        for (let child = node.firstChild; child; child = child.nextSibling) {
          if (!NAMES.has(child.name)) continue;
          add(kind, text(child.from, child.to), child.from);
          break;
        }
      } else if (name === "VariableDeclaration" && !inside) {
        for (const child of node.getChildren("VariableDefinition")) add("variável", text(child.from, child.to), child.from);
      }
      if (name === "Block" || name === "Body") inside++;
    },
    leave: ({ name }) => { if (name === "Block" || name === "Body") inside--; },
  });
  return found;
}
