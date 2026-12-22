// Only fixed, locally drawn stickers are rendered. Never interpret markup in chat text.
const labels=['收到啦','抱抱','等你呀','笑出声','想一想','晚安']
export const stickers=labels.map(x=>'[表情·'+x+']')
const features=[
  'M29 34l4 3 7-9M55 34l4 3 7-9M42 43q6 7 12 0',
  'M30 35q6-7 11 0M54 35q6-7 11 0M45 42q3 4 6 0M24 52l13 5M72 52l-13 5',
  'M34 31v6M62 31v6M44 43q4-5 8 0M24 55l16 1M72 55l-16 1',
  'M30 29l10 5-10 3M66 29l-10 5 10 3M40 42h16q-8 16-16 0',
  'M31 33h8M57 33h8M43 44h10M62 47l-12 6M71 17q0-9 9-6t-4 12M76 27v1',
  'M29 34q6 6 11 0M56 34q6 6 11 0M45 42q3 4 6 0M68 16h8l-8 8h8M79 6h8l-8 8h8'
]
export function sticker(text){
 const n=stickers.indexOf(text)
 if(n<0)return ''
 const color=['#fde7a8','#ffd3c7','#cfe7dc','#ffe1b1','#e1dcff','#cbdcf9'][n]
 return '<span class="sticker"><svg aria-hidden="true" viewBox="0 0 96 68"><path fill="'+color+'" stroke="#41514a" stroke-width="2" d="M15 43Q10 22 30 17Q34 6 42 5L43 15Q80 13 81 43Q81 61 48 61T15 43"/><path fill="none" stroke="#34453f" stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="'+features[n]+'"/><path stroke="#f29884" stroke-width="5" stroke-linecap="round" d="M26 41h5M65 41h5"/></svg>'+labels[n]+'</span>'
}
