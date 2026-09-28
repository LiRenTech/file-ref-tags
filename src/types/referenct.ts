// 引用项数据结构
export interface ReferenceItem {
  id: string;
  type: "file" | "file-snippet" | "global-snippet" | "comment";
  title: string;
  filePath?: string;
  snippet?: string;
  comment?: string;
  createdAt: string;
  updatedAt: string;
  targetFilePath?: string;
  groupId?: string; // 新增：所属标签组ID
  workspaceId?: string; // 新增：所属工作区ID（用于多根工作区）
}

// 标签组数据结构
export interface ReferenceGroup {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

// 工作区数据结构
export interface WorkspaceData {
  version: string; // 数据格式版本，用于未来迁移
  workspaceId: string; // 工作区标识符
  references: ReferenceItem[];
  groups: ReferenceGroup[];
  metadata: {
    createdAt: string;
    updatedAt: string;
  };
}