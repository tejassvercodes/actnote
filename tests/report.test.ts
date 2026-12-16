import {expect,it} from 'vitest'
import {ReportSuggestion} from '../src/components/ui'
it('opens a blank email without attaching the suggestion',()=>{
 const link=ReportSuggestion()
 expect(link.props.href).toBe('mailto:actnote.ai@gmail.com')
 expect(link.props.children).toBe('Report a problem with this suggestion')
})
