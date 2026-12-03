import {
  detectColumnType,
  detectSemanticType,
  profileColumn,
  profileDataset,
  type ColumnProfile,
  type DataRow,
} from './profiling'

export type ColumnInfo = {
  name: string
  basicType: string
  semanticType: string
}

export type Analysis = {
  columns: string[]
  columnTypes: ColumnInfo[]
  profiles: ColumnProfile[]
  summary: ReturnType<typeof profileDataset>
  numericProfiles: ColumnProfile[]
  categoryProfiles: ColumnProfile[]
}

// Everything a page needs to draw itself.
export type DashboardModel = Analysis & {
  data: DataRow[]
  fileName: string
}

// Same logic that used to live inside App.tsx, moved here unchanged:
// detect column types, then profile every column and the whole dataset.
export function analyseDataset(data: DataRow[]): Analysis {
  const columns = data.length > 0 ? Object.keys(data[0]) : []

  // STEP 3: Analyse every column
  const columnTypes: ColumnInfo[] = columns.map((column) => {
    const values = data.map((row) => row[column])
    const basicType = detectColumnType(values)

    return {
      name: column,
      basicType,
      semanticType: detectSemanticType(column, basicType),
    }
  })

  // STEP 3B: Profile every column and the whole dataset
  const profiles = columnTypes.map((column) =>
    profileColumn(
      column.name,
      data.map((row) => row[column.name]),
      column.basicType,
      column.semanticType
    )
  )

  return {
    columns,
    columnTypes,
    profiles,
    summary: profileDataset(data.length, profiles),
    numericProfiles: profiles.filter((p) => p.numeric !== null),
    categoryProfiles: profiles.filter((p) => p.topValues.length > 0),
  }
}
