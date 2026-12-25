import { describe, expect, it } from 'vitest'
import { openApiSpec } from '../../src/app/docs/openapi'

const collectRefs = (node: unknown, out: string[] = []): string[] => {
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, out)
  } else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === '$ref' && typeof v === 'string') out.push(v)
      else collectRefs(v, out)
    }
  }
  return out
}

describe('openApiSpec', () => {
  it('documents all 41 mounted API operations', () => {
    const operations = Object.entries(openApiSpec.paths).flatMap(([path, methods]) =>
      Object.keys(methods).map(m => `${m.toUpperCase()} ${path}`),
    )
    expect(openApiSpec.openapi).toBe('3.1.0')
    expect(operations).toHaveLength(41)
  })

  it('has valid internal $ref pointers', () => {
    const refs = collectRefs(openApiSpec)
    expect(refs.length).toBeGreaterThan(0)
    for (const ref of refs) {
      expect(ref.startsWith('#/components/schemas/')).toBe(true)
      const name = ref.replace('#/components/schemas/', '')
      expect(openApiSpec.components.schemas).toHaveProperty(name)
    }
  })
})
