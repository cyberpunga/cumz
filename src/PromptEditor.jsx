import React, { useEffect, useMemo } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { Plugin } from "@tiptap/pm/state";
import { Node, mergeAttributes } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";

const VARIABLES = [
  { name: "tema", label: "tema" },
  { name: "corpus", label: "corpus" },
  { name: "memoria", label: "memoria" },
];

const variablePattern = /\{\{([\p{L}_][\p{L}\p{N}_-]*)\}\}/gu;

function makeVariableNode() {
  return Node.create({
    name: "promptVariable",
    inline: true,
    group: "inline",
    atom: true,
    selectable: false,
    addKeyboardShortcuts() {
      return {
        Backspace: () => {
          const { empty, $from } = this.editor.state.selection;
          if (!empty || $from.nodeBefore?.type !== this.type) return false;
          return this.editor.commands.deleteRange({ from: $from.pos - 1, to: $from.pos });
        },
      };
    },
    addProseMirrorPlugins() {
      const type = this.type;
      return [new Plugin({
        props: {
          handleDOMEvents: {
            blur(view) {
              view.dispatch(view.state.tr.setMeta("finishVariable", true));
              return false;
            },
          },
        },
        appendTransaction(transactions, previous, state) {
          const finish = transactions.some(tr => tr.getMeta("finishVariable"));
          if (!finish && previous.doc.eq(state.doc) && previous.selection.eq(state.selection)) return;
          const tr = state.tr;
          state.doc.descendants((node, pos) => {
            if (!node.isText) return;
            for (const match of node.text.matchAll(variablePattern)) {
              const start = pos + match.index;
              const end = start + match[0].length;
              const name = match[1];
              // Leave custom names editable until the cursor exits the braces.
              const inside = state.selection.from > start && state.selection.from < end;
              const complete = VARIABLES.some(item => item.name === name);
              if (inside && !finish && !(complete && state.selection.from === end - 2)) continue;
              tr.replaceWith(tr.mapping.map(start), tr.mapping.map(end), type.create({ name }));
            }
          });
          if (tr.docChanged) return tr;
        },
      })];
    },
    addAttributes() {
      return { name: { default: "tema" } };
    },
    parseHTML() {
      return [{ tag: "span[data-prompt-variable]", getAttrs: (element) => ({ name: element.getAttribute("data-prompt-variable") }) }];
    },
    renderHTML({ node, HTMLAttributes }) {
      const { name } = node.attrs;
      const known = VARIABLES.some(item => item.name === name);
      return ["span", mergeAttributes(HTMLAttributes, { "data-prompt-variable": name, class: "prompt-variable", title: known ? name : "Variable sin definir. Se enviará como texto literal." }), `{{${name}}}`];
    },
    renderText({ node }) {
      return `{{${node.attrs.name}}}`;
    },
  });
}

function parsePrompt(value) {
  const pattern = variablePattern;
  const content = [];
  let lastIndex = 0;
  for (const match of value.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > lastIndex) content.push({ type: "text", text: value.slice(lastIndex, index) });
    content.push({ type: "promptVariable", attrs: { name: match[1] } });
    lastIndex = index + match[0].length;
  }
  if (lastIndex < value.length) content.push({ type: "text", text: value.slice(lastIndex) });
  return { type: "doc", content: [{ type: "paragraph", content }] };
}

export default function PromptEditor({ value, onChange }) {
  const extensions = useMemo(() => [StarterKit.configure({ heading: false, blockquote: false, bulletList: false, orderedList: false, codeBlock: false, horizontalRule: false }), makeVariableNode()], []);
  const editor = useEditor({
    extensions,
    content: parsePrompt(value),
    editorProps: {
      attributes: { class: "prompt-editor", "aria-label": "Instrucción de escritura" },
      transformPastedText(text) { return text; },
    },
    onUpdate: ({ editor: current }) => onChange(current.getText({ blockSeparator: "\n" })),
  });

  useEffect(() => {
    if (!editor) return;
    const currentValue = editor.getText({ blockSeparator: "\n" });
    if (currentValue !== value) editor.commands.setContent(parsePrompt(value), { emitUpdate: false });
  }, [editor, value]);

  function insertVariable(name) {
    if (!editor) return;
    editor.chain().focus().insertContent({ type: "promptVariable", attrs: { name } }).run();
  }

  return <div className="prompt-editor-wrap">
    <EditorContent editor={editor} />
    <div className="variable-chips" aria-label="Insertar variable">
      {VARIABLES.map(({ name, label }) => <button key={name} type="button" className="variable-chip" onMouseDown={(event) => event.preventDefault()} onClick={() => insertVariable(name)} title={`Insertar {{${name}}} en el cursor`}>{label}</button>)}
    </div>
  </div>;
}
