import { clinical } from './connectionService'
export const issueInvite = (type, resource) => clinical('issueInvite', { type, ...resource })
export const listInvites = () => clinical('listInvites', {})
export const revokeInvite = (id) => clinical('revokeInvite', { id })
export const reviewInvite = (secret) => clinical('reviewInvite', { secret })
export const redeemInvite = ({ type, ticket, id }, secret) =>
  clinical('redeemInvite', { type, id, ticket, secret })
export const qrPrefix = 'medi-reminder:v1:'
export async function decodeInvite(image, width, height) {
  const { default: decode } = await import('jsqr')
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 960 / Math.max(width, height))
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const content = decode(pixels.data, canvas.width, canvas.height)?.data
  if (content?.startsWith(qrPrefix) && /^[a-zA-Z0-9_-]{43}$/.test(content.slice(qrPrefix.length)))
    return content.slice(qrPrefix.length)
  return null
}
