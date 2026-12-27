export interface IBillingRunSummary {
  renewed: number
  trialsEnded: number
  invoicesCreated: number
  overdue: number
  pastDue: number
  canceledAtPeriodEnd: number
}

export interface ISimulationClockState {
  simulatedNow: string
  realNow: string
  isSimulated: boolean
}

export interface ISimulationActionResult {
  clock: ISimulationClockState
  run: IBillingRunSummary | null
}
