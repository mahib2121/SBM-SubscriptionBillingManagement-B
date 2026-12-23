// Types shared inside or outside the product module.
import { z } from 'zod'
import { ProductValidation } from './product.validation'

export type TProductCreateInput = z.infer<typeof ProductValidation.create>
export type TProductUpdateInput = z.infer<typeof ProductValidation.update>
export type TProductListQuery = z.infer<typeof ProductValidation.list>
