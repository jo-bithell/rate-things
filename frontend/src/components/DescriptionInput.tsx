interface Props {
  value: string
  onChange: (value: string) => void
  placeholder?: string
}

export default function DescriptionInput({ value, onChange, placeholder = 'Description' }: Props) {
  return (
    <textarea
      aria-label="Description"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={5}
      className="input-field block resize-y"
    />
  )
}
