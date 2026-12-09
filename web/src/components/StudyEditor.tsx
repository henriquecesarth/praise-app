import React, { useEffect, useState } from 'react';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import type { Editor } from '@tiptap/core';
import { STUDY_BODY_MAX } from './studyLimits';
import {
  cleanPastedHtml,
  normalizeTypedUrl,
  prepareStudyMarkdown,
  studyExtensions,
} from './studyEditorConfig';
import '../styles/preparation.css';

interface StudyEditorProps {
  /** Markdown the editor opens with. Later changes are ignored: remount with a `key` to load another study. */
  initialMarkdown: string;
  onChange: (markdown: string) => void;
  /** Id of the element that labels the editing area. */
  labelId: string;
  disabled?: boolean;
}

const markdownOf = (editor: Editor) => editor.getMarkdown().trim();

const Button: React.FC<{
  /** Accessible name; when the visible text is only a letter, pass `hiddenLabel` to carry the full word. */
  label?: string;
  title: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ label, title, active, disabled, onClick, children }) => (
  <button
    type="button"
    className="lv-editor__tool"
    aria-label={label}
    title={title}
    aria-pressed={active}
    disabled={disabled}
    // Keep the selection inside the editor when a tool is pressed.
    onMouseDown={(e) => e.preventDefault()}
    onClick={onClick}
  >
    {children}
  </button>
);

export const StudyEditor: React.FC<StudyEditorProps> = ({ initialMarkdown, onChange, labelId, disabled }) => {
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  const editor = useEditor({
    extensions: studyExtensions(),
    content: prepareStudyMarkdown(initialMarkdown),
    contentType: 'markdown',
    editable: !disabled,
    editorProps: {
      attributes: {
        class: 'lv-editor__content lv-md',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': labelId,
      },
      transformPastedHTML: cleanPastedHtml,
    },
    onUpdate: ({ editor: current }) => onChange(markdownOf(current)),
  });

  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current?.isActive('bold') ?? false,
      italic: current?.isActive('italic') ?? false,
      title: current?.isActive('heading', { level: 1 }) ?? false,
      subtitle: current?.isActive('heading', { level: 2 }) ?? false,
      bullets: current?.isActive('bulletList') ?? false,
      numbers: current?.isActive('orderedList') ?? false,
      quote: current?.isActive('blockquote') ?? false,
      link: current?.isActive('link') ?? false,
      length: current ? markdownOf(current).length : 0,
    }),
  });

  // The save in progress locks the text; useEditor does not always apply a later `editable` change itself.
  useEffect(() => {
    // Only on a real change, and silently: opening the editor must not rewrite the stored text.
    if (editor && editor.isEditable === disabled) editor.setEditable(!disabled, false);
  }, [editor, disabled]);

  if (!editor) return null;
  const run = () => editor.chain().focus();

  const openLink = () => {
    setLinkValue(editor.getAttributes('link').href ?? '');
    setLinkError(null);
    setLinkOpen(true);
  };

  const applyLink = () => {
    const href = normalizeTypedUrl(linkValue);
    if (!href) {
      setLinkError('Use um endereço que comece com http:// ou https://.');
      return;
    }
    if (editor.state.selection.empty && !editor.isActive('link')) {
      // Nothing selected: the address itself becomes the visible, clickable text.
      run().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run();
    } else {
      run().extendMarkRange('link').setLink({ href }).run();
    }
    setLinkOpen(false);
  };

  const removeLink = () => {
    run().extendMarkRange('link').unsetLink().run();
    setLinkOpen(false);
  };

  const over = state.length > STUDY_BODY_MAX;

  return (
    <div className="lv-editor">
      <div className="lv-editor__toolbar" role="toolbar" aria-label="Formatação do texto" aria-controls="study-editor-area">
        <Button title="Negrito (Ctrl+B)" active={state.bold} disabled={disabled} onClick={() => run().toggleBold().run()}>
          <strong aria-hidden="true">N</strong>
          <span className="lv-editor__sr">Negrito</span>
        </Button>
        <Button title="Itálico (Ctrl+I)" active={state.italic} disabled={disabled} onClick={() => run().toggleItalic().run()}>
          <em aria-hidden="true">I</em>
          <span className="lv-editor__sr">Itálico</span>
        </Button>
        <span className="lv-editor__sep" aria-hidden="true" />
        <Button label="Título" title="Título" active={state.title} disabled={disabled} onClick={() => run().toggleHeading({ level: 1 }).run()}>
          Título
        </Button>
        <Button label="Subtítulo" title="Subtítulo" active={state.subtitle} disabled={disabled} onClick={() => run().toggleHeading({ level: 2 }).run()}>
          Subtítulo
        </Button>
        <span className="lv-editor__sep" aria-hidden="true" />
        <Button label="Lista com marcadores" title="Lista com marcadores" active={state.bullets} disabled={disabled} onClick={() => run().toggleBulletList().run()}>
          • Lista
        </Button>
        <Button label="Lista numerada" title="Lista numerada" active={state.numbers} disabled={disabled} onClick={() => run().toggleOrderedList().run()}>
          1. Lista
        </Button>
        <Button label="Citação" title="Citação" active={state.quote} disabled={disabled} onClick={() => run().toggleBlockquote().run()}>
          “ Citação
        </Button>
        <Button label="Link" title="Inserir ou editar link" active={state.link || linkOpen} disabled={disabled} onClick={openLink}>
          Link
        </Button>
      </div>

      {linkOpen && (
        <div className="lv-editor__link">
          <label>
            Endereço do link
            <input
              className="input-field"
              type="text"
              inputMode="url"
              autoFocus
              autoComplete="off"
              placeholder="https://"
              aria-invalid={linkError ? true : undefined}
              aria-describedby={linkError ? 'study-link-error' : undefined}
              value={linkValue}
              onChange={(e) => { setLinkValue(e.target.value); setLinkError(null); }}
              onKeyDown={(e) => {
                // Enter must apply the link, not submit the study form around the editor.
                if (e.key === 'Enter') { e.preventDefault(); applyLink(); }
                if (e.key === 'Escape') { e.preventDefault(); setLinkOpen(false); editor.commands.focus(); }
              }}
            />
          </label>
          <div className="lv-prep__actions">
            <button type="button" className="lv-btn lv-btn--accent" onClick={applyLink}>Aplicar</button>
            {state.link && <button type="button" className="lv-btn" onClick={removeLink}>Remover link</button>}
            <button type="button" className="lv-btn" onClick={() => { setLinkOpen(false); editor.commands.focus(); }}>Cancelar</button>
          </div>
          {linkError && <p id="study-link-error" className="lv-editor__error" role="alert">{linkError}</p>}
        </div>
      )}

      <div id="study-editor-area">
        <EditorContent editor={editor} />
      </div>
      <p className={`lv-prep__meta ${over ? 'lv-editor__error' : ''}`} role={over ? 'alert' : undefined}>
        {over ? `O texto passou do limite: ${state.length} de ${STUDY_BODY_MAX} caracteres.` : `${state.length} de ${STUDY_BODY_MAX} caracteres`}
      </p>
    </div>
  );
};
