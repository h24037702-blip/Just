// Latest-request-wins guard. Inspired by SWR's request timestamp checks;
// deliberately no additional cache, dependency, timer or network request.
export const createLatestRequestGate = () => {
  let revision = 0
  return {
    begin: () => {
      const own = ++revision
      return () => own === revision
    },
    invalidate: () => { revision++ },
  }
}
