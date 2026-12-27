export interface IActivityListQuery {
  page?: number
  limit?: number
  actorUserId?: string
  entityType?: string
  action?: string
  from?: string
  to?: string
}
