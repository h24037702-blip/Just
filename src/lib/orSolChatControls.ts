import { hasOnlyResidentTools, isOrSolRoute } from '../../supabase/functions/_shared/or-sol-policy'
export { isOrSolRoute }
export type OrSolControls={flex:boolean;workUntil:number;attempted:boolean;periodEnd:number}
const PERIOD=12*60*60*1000
const key=(owner:string)=>'veyr-or-sol-controls-v1:'+owner
export const readOrSolControls=(owner:string):OrSolControls=>{
  try{
    const v=JSON.parse(localStorage.getItem(key(owner))??'{}')
    return {flex:v.flex!==false,workUntil:Number(v.workUntil)||0,attempted:v.attempted===true,periodEnd:Number(v.periodEnd)||0}
  }catch{return {flex:true,workUntil:0,attempted:false,periodEnd:0}}
}
export const setOrSolFlex=(owner:string,flex:boolean)=>{
  const v={...readOrSolControls(owner),flex}
  localStorage.setItem(key(owner),JSON.stringify(v));return v
}
export const toggleOrSolWork=(owner:string,now=Date.now())=>{
  const v=readOrSolControls(owner)
  const end=v.periodEnd>now?v.periodEnd:now+PERIOD
  const next={...v,workUntil:v.workUntil>now?0:end,attempted:v.periodEnd>now?v.attempted:false,periodEnd:end}
  localStorage.setItem(key(owner),JSON.stringify(next));return next
}
export const reserveOrSolLongCache=(owner:string,tools:unknown,now=Date.now())=>{
  const v=readOrSolControls(owner)
  if(!v.flex||v.workUntil<=now||v.attempted||!hasOnlyResidentTools(tools))return false
  // Reserve before the call. A disconnect must not permit a second long write.
  try{localStorage.setItem(key(owner),JSON.stringify({...v,attempted:true}));return true}catch{return false}
}
