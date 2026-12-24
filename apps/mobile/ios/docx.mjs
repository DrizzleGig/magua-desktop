// Selected character profiles only. Never write archive paths or follow Word relationships.
import {unzipSync} from 'fflate'

const main = 'word/document.xml'
const namespaces = new Set(['http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main'])
const omit = new Set(['del','moveFrom','drawing','object','pict','txbxContent','instrText','altChunk'])
const failure = '无法读取这份 Word 人设。请另存为普通 DOCX 或 UTF-8 文本后重试。'
function documentText(encoded) {
  if (typeof encoded !== 'string' || encoded.length > 11184812) throw Error(failure)
  const bytes = Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
  if (bytes.length>8388608 || bytes[0]!==80 || bytes[1]!==75) throw Error(failure)
  let count=0, size=0, total=0
  const parts = unzipSync(bytes,{filter(entry) {
    total+=entry.originalSize
    if (++count>512 || total>16*1024*1024) throw Error(failure)
    if (entry.name!==main) return false
    if (size || !entry.originalSize || entry.originalSize>2*1024*1024 ||
        !entry.size || entry.size>bytes.length || (!entry.compression && entry.size!==entry.originalSize)) throw Error(failure)
    size=entry.originalSize
    return true
  }})
  if (!size || parts[main]?.length!==size) throw Error(failure)
  const xml = new TextDecoder('utf-8',{fatal:true}).decode(parts[main])
  if (/<!DOCTYPE|<!ENTITY|\0|<\?xml-stylesheet/i.test(xml)) throw Error(failure)
  const doc = new DOMParser().parseFromString(xml,'application/xml')
  const root = doc.documentElement
  const ns = root.namespaceURI
  if (!namespaces.has(ns) || root.localName!=='document' || doc.getElementsByTagName('parsererror').length) throw Error(failure)
  const body = Array.from(root.children).find(el=>el.namespaceURI===ns && el.localName==='body')
  let text=''
  function walk(el,depth) {
    if (depth>80) throw Error(failure)
    if (el.namespaceURI!==ns || omit.has(el.localName)) return
    if (el.localName==='t') text+=el.textContent
    else if (el.localName==='tab') text+=' '
    else if (el.localName==='br' || el.localName==='cr') text+='\n'
    else {
      for (const child of el.children) walk(child,depth+1)
      if (el.localName==='p') text+='\n'
    }
    if (text.length>65536) throw Error(failure)
  }
  if (body) walk(body,0)
  if (!text.trim()) throw Error(failure)
  return text.trim()
}
window.MaguaNative.personaDocx = () => true
window.MaguaNative.readPersonaDocx = value => {
  try { return documentText(value) }
  catch (error) { throw Error(failure,{cause:error}) }
}
