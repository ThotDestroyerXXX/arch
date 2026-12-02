export interface SplitResult {
  masks: HTMLElement[]
  chars: HTMLElement[]
  revert: () => void
}

/**
 * Splits a purely decorative (aria-hidden) text node into masked letters.
 * The accessible name lives in a sibling .sr-only node and is never touched.
 */
export function splitLetters(el: HTMLElement): SplitResult {
  if (el.getAttribute('aria-hidden') !== 'true') {
    throw new Error('splitLetters: only split aria-hidden decorative copies')
  }
  const original = el.textContent ?? ''
  const masks: HTMLElement[] = []
  const chars: HTMLElement[] = []
  const frag = document.createDocumentFragment()

  for (const ch of original.trim()) {
    const mask = document.createElement('span')
    mask.className = 'char-mask'
    const char = document.createElement('span')
    char.className = 'char'
    char.textContent = ch
    mask.appendChild(char)
    frag.appendChild(mask)
    masks.push(mask)
    chars.push(char)
  }

  el.replaceChildren(frag)

  return {
    masks,
    chars,
    revert: () => {
      el.textContent = original
    },
  }
}

export interface WordSplit {
  words: HTMLElement[]
  revert: () => void
}

/**
 * Splits a decorative (aria-hidden) heading copy into masked words, keeping the spaces
 * as plain text so line breaking stays natural. The accessible name lives in a sibling
 * .sr-only node.
 */
export function splitWords(el: HTMLElement): WordSplit {
  if (el.getAttribute('aria-hidden') !== 'true') {
    throw new Error('splitWords: only split aria-hidden decorative copies')
  }
  const original = el.textContent ?? ''
  const words: HTMLElement[] = []
  const frag = document.createDocumentFragment()
  original
    .trim()
    .split(/\s+/)
    .forEach((text, i) => {
      if (i > 0) frag.appendChild(document.createTextNode(' '))
      const mask = document.createElement('span')
      mask.className = 'word-mask'
      const word = document.createElement('span')
      word.className = 'word'
      word.textContent = text
      mask.appendChild(word)
      frag.appendChild(mask)
      words.push(word)
    })
  el.replaceChildren(frag)
  return {
    words,
    revert: () => {
      el.textContent = original
    },
  }
}
