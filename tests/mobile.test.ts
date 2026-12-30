import assert from 'node:assert/strict'
import test from 'node:test'
import { production, routeFromLink } from '../src/mobile'

test('Orbit app links preserve market, receipt and community routes', () => {
  for (const path of [
    '#market/4/12/yes',
    '#market/4/13/receipt/GABC',
    '#feed/post/a34b',
    '#traders/GABC',
    '#feed/group/Technology',
    '#portfolio',
  ]) {
    assert.equal(routeFromLink(production + '/' + path), path)
  }
})

test('External origins, web assets and malformed app links stay outside the app router', () => {
  for (const url of [
    'https://example.org/#markets',
    'http://orbitpmm.vercel.app/#markets',
    production + '/Orbit-PMM-v5.apk#markets',
    production + '/#feed/<tag>',
    production + '/#misc',
    'invalid',
  ]) {
    assert.equal(routeFromLink(url), '')
  }
})
