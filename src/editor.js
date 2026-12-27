import { StarterKit } from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import { Image } from '@tiptap/extension-image'
import { Markdown } from '@tiptap/markdown'

const attachment = /^attachment:([a-f0-9-]{36})$/i

// The editor stores only asset IDs. HTML or Markdown supplied by another author cannot
// make the reader load an external tracking pixel or another space's private image.
export const editorExtensions = (client, spaceId) => [
  StarterKit.configure({ link: { openOnClick: false, autolink: false } }),
  TableKit.configure({ table: { resizable: true } }),
  Image.extend({
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement('img')
        dom.alt = node.attrs.alt || '图片'
        const match = attachment.exec(node.attrs.src)
        const controller = new AbortController()
        if (match) {
          client
            .image(spaceId, match[1], controller.signal)
            .then(({ data, mediaType }) => {
              if (!controller.signal.aborted && /^image\/(png|jpeg|webp|gif)$/.test(mediaType))
                dom.src = 'data:' + mediaType + ';base64,' + data
            })
            .catch(() => {
              if (!controller.signal.aborted) dom.alt = '图片不可用'
            })
        }
        return { dom, destroy: () => controller.abort() }
      }
    },
  }),
  Markdown.configure({ markedOptions: { gfm: true } }),
]

export const download = (editor) => {
  const file = URL.createObjectURL(new Blob([editor.getMarkdown()], { type: 'text/markdown;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = file
  link.download = '笔记.md'
  link.click()
  setTimeout(() => URL.revokeObjectURL(file), 1000)
}
