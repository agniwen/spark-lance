import type React from 'react'

export function Form({ className, ...props }: React.ComponentProps<'form'>): React.ReactElement {
  return <form className={className} data-slot="form" {...props} />
}
