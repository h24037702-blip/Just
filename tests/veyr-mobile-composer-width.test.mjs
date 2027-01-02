import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
test('mobile composer dedicates a full-width row to text and retains all action controls',()=>{
 const css=readFileSync('src/pages/ChatPage.css','utf8')
 const mobile=css.slice(css.indexOf('/* Keep the editor independent'),css.indexOf('.checkin-card'))
 assert.match(mobile,/grid-template-columns: auto auto auto minmax\(0, 1fr\)/)
 assert.match(mobile,/\.composer-row > textarea\s*\{[^}]*grid-column: 1 \/ -1;[^}]*grid-row: 1;[^}]*width: 100%;[^}]*min-width: 0;/s)
 assert.match(mobile,/\.composer-row > \.attachment-trigger,[\s\S]*?\.composer-row > \.injection-trigger\s*\{\s*grid-row: 2;/)
 assert.match(mobile,/\.composer-row > \.btn-primary\s*\{[^}]*grid-row: 2;/s)
})
