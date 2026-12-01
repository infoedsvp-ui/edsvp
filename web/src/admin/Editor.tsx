import { useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import Link from '@tiptap/extension-link'
import Placeholder from '@tiptap/extension-placeholder'

type Props = {
  value: string
  onChange: (html: string) => void
  onUploadImage: (file: File) => Promise<string | null>
}

/** Éditeur riche léger pour les publications (TipTap). */
export default function Editor({ value, onChange, onUploadImage }: Props) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [imageError, setImageError] = useState('')

  const editor = useEditor({
    extensions: [
      StarterKit,
      Image.configure({ HTMLAttributes: { class: 'article-image' } }),
      Link.configure({ openOnClick: false, HTMLAttributes: { rel: 'noopener noreferrer' } }),
      Placeholder.configure({ placeholder: 'Rédigez votre actualité ici…' }),
    ],
    content: value,
    editorProps: {
      attributes: { class: 'tiptap-content', 'aria-label': 'Contenu de la publication' },
    },
    onUpdate: ({ editor: instance }) => onChange(instance.getHTML()),
  })

  // Charge un article existant dans l'éditeur lors de l'ouverture du formulaire.
  useEffect(() => {
    if (editor && value !== editor.getHTML()) {
      editor.commands.setContent(value || '<p></p>', false)
    }
  }, [editor, value])

  const insertImage = async (file: File) => {
    setUploading(true)
    setImageError('')
    const url = await onUploadImage(file)
    setUploading(false)
    if (!url) {
      setImageError('Image impossible à téléverser.')
      return
    }
    editor?.chain().focus().setImage({ src: url, alt: '' }).run()
    if (fileInput.current) fileInput.current.value = ''
  }

  const setLink = () => {
    if (!editor) return
    const previous = editor.getAttributes('link').href as string | undefined
    const url = window.prompt('Adresse du lien (laisser vide pour supprimer) :', previous || 'https://')
    if (url === null) return
    if (!url.trim()) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run()
      return
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run()
  }

  const button = (
    label: string,
    action: () => void,
    active = false,
    title?: string,
  ) => (
    <button
      type="button"
      className={`editor-tool ${active ? 'active' : ''}`}
      onClick={action}
      title={title || label}
      aria-label={label}
    >
      {label}
    </button>
  )

  return (
    <div className="editor">
      <div className="editor-toolbar" role="toolbar" aria-label="Mise en forme">
        {button('B', () => editor?.chain().focus().toggleBold().run(), editor?.isActive('bold'), 'Gras')}
        {button('I', () => editor?.chain().focus().toggleItalic().run(), editor?.isActive('italic'), 'Italique')}
        {button('H2', () => editor?.chain().focus().toggleHeading({ level: 2 }).run(), editor?.isActive('heading', { level: 2 }), 'Titre')}
        {button('H3', () => editor?.chain().focus().toggleHeading({ level: 3 }).run(), editor?.isActive('heading', { level: 3 }), 'Sous-titre')}
        {button('• Liste', () => editor?.chain().focus().toggleBulletList().run(), editor?.isActive('bulletList'), 'Liste à puces')}
        {button('1. Liste', () => editor?.chain().focus().toggleOrderedList().run(), editor?.isActive('orderedList'), 'Liste numérotée')}
        {button('❝', () => editor?.chain().focus().toggleBlockquote().run(), editor?.isActive('blockquote'), 'Citation')}
        {button('🔗', setLink, editor?.isActive('link'), 'Lien')}
        {button('🖼', () => fileInput.current?.click(), false, 'Insérer une image')}
        {button('—', () => editor?.chain().focus().setHorizontalRule().run(), false, 'Séparateur')}
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) void insertImage(file)
        }}
      />

      <EditorContent editor={editor} />

      {(uploading || imageError) && (
        <p className="editor-hint">{uploading ? 'Téléversement de l’image…' : imageError}</p>
      )}
    </div>
  )
}
